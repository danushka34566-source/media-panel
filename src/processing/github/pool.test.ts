/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { managedWorkerSchema } from './schema';
import { reconcileManagedWorkers } from './pool';
import { Pool } from 'pg';
jest.setTimeout(30000);
let mockDb: PGlite, mockTail: Promise<unknown> = Promise.resolve();
let mockPool: Pool | undefined;
const mockQuery = async (text: string, params?: unknown[]) => {
  if (mockPool) {
    const raw = await mockPool.query(text, params);
    return Array.isArray(raw) ? raw.at(-1)! : raw;
  }
  const result = !params && text.trim().includes(';') ? (await mockDb.exec(text)).at(-1)! : await mockDb.query(text, params);
  return { rows: result.rows as Record<string, unknown>[], rowCount: result.rows.length || result.affectedRows || 0 };
};
jest.mock('@/platforms/postgres', () => ({ query: (...args: [string, unknown[]?]) => mockQuery(...args),
  withPostgresTransaction: (callback: (client: unknown) => Promise<unknown>) => {
    if (mockPool) return (async () => {
      const client = await mockPool!.connect();
      try {
        await client.query('BEGIN');
        const result = await callback(client);
        await client.query('COMMIT'); return result;
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    })();
    const task = mockTail.catch(() => undefined).then(async () => {
      await mockDb.exec('BEGIN');
      try { const value = await callback({ query: mockQuery }); await mockDb.exec('COMMIT'); return value; }
      catch (error) { await mockDb.exec('ROLLBACK'); throw error; }
    }); mockTail = task; return task;
  } }));
jest.mock('./store', () => ({ ensureManagedWorkers: async () => {} }));
jest.mock('./security', () => ({ managedPanelOrigin: () => 'https://panel.example.test' }));
let mockDemand = 2, mockFailure = false, mockQueueUnavailable = false, mockQueueDrains = false;
let mockRemote: { id: number; status: string; conclusion: string | null; display_title: string; head_sha: string; path: string; html_url: string }[] = [];
const mockDispatches: { reservation: string; repository: string }[] = [];
jest.mock('../transport', () => ({ supportsProcessorDevices: async () => true, getProcessingTransport: async () => ({ ready: true,
  settings: { orchestratorEnabled: true, videoProcessingEnabled: true, processorRegistrationEnabled: false } }),
processingRequest: async () => new Response(JSON.stringify({ pending: mockDemand }), { status: mockQueueUnavailable ? 503 : 200 }) }));
jest.mock('./client', () => ({ GithubRequestError: class extends Error {}, githubToken: async () => 'fixture-token',
  repoPath: (name: string) => '/repos/' + name, synchronizeRepository: async () => {},
  github: async (_token: string, path: string, init?: RequestInit) => {
    if (path.startsWith('/repositories/')) {
      const other = path.endsWith('/12');
      return { id: other ? 12 : 11, owner: { id: other ? 33 : 22 }, full_name: other ? 'fixture-two/renamed' : 'fixture/renamed', default_branch: 'main' };
    }
    if (path.includes('/git/ref/')) {
      if (mockQueueDrains) mockDemand = 0;
      return { object: { sha: 'a'.repeat(40) } };
    }
    if (path.includes('/commits/')) return { sha: 'source-head' };
    if (path.includes('/dispatches')) {
      const body = JSON.parse(init?.body as string);
      mockDispatches.push({ reservation: body.inputs.reservation, repository: path });
      if (mockFailure) throw new Error('Simulated dispatch response loss');
      return undefined;
    }
    if (path.includes('/actions/runs/')) return mockRemote.find(run => String(run.id) === path.split('/').at(-1));
    if (path.includes('/actions/runs?')) {
      const status = new URL('https://api.github.com' + path).searchParams.get('status');
      const list = mockRemote.filter(run => !status || run.status === status);
      return { total_count: list.length, workflow_runs: list };
    }
    throw new Error('Unexpected fixture GitHub request');
  } }));
const owner = randomUUID();
beforeAll(async () => {
  const url = process.env.NILEFRAME_WORKER_TEST_DATABASE_URL;
  if (url) {
    const parsed = new URL(url);
    if (parsed.hostname !== '127.0.0.1' || !/^\/nfworkers_[a-f0-9]+$/.test(parsed.pathname)) throw new Error('Refusing non-disposable test database');
    mockPool = new Pool({ connectionString: url, max: 12 });
  }
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await mockQuery(`CREATE TABLE auth_users(id uuid PRIMARY KEY,status text,role text);
    CREATE TABLE nileframe_processor_devices(id uuid PRIMARY KEY,revoked_at timestamptz);
    CREATE TABLE media(id text PRIMARY KEY,transcode_status text,transcode_error text,updated_at timestamptz DEFAULT now());
    CREATE TABLE nileframe_processor_assignments(media_id text PRIMARY KEY,device_id uuid);
    ${managedWorkerSchema}`);
}, 30000);
beforeEach(async () => {
  await mockQuery('TRUNCATE nileframe_github_runs,nileframe_github_repositories,nileframe_github_accounts,nileframe_processor_devices,auth_users,media,nileframe_processor_assignments');
  await mockQuery('INSERT INTO auth_users VALUES($1,\'active\',\'admin\')', [owner]);
  await mockQuery('INSERT INTO nileframe_github_accounts(id,owner,login,credential,enabled,worker_limit,provision_state) VALUES(\'22\',$1,\'fixture\',\'encrypted-fixture\',true,5,\'ready\')', [owner]);
  await mockQuery('INSERT INTO nileframe_github_repositories(id,account_id,full_name,branch,enabled,ready_sha,source_sha) VALUES(\'11\',\'22\',\'fixture/original\',\'main\',true,$1,\'source-head\')', ['a'.repeat(40)]);
  mockRemote = []; mockDispatches.length = 0; mockDemand = 2; mockFailure = false; mockQueueUnavailable = false; mockQueueDrains = false;
});
afterAll(async () => { await mockTail.catch(() => undefined); await mockDb.close(); await mockPool?.end(); });
const counts = async () => (await mockQuery('SELECT count(*)::int AS count FROM nileframe_github_runs WHERE state IN (\'reserved\',\'uncertain\',\'queued\',\'in_progress\',\'draining\')')).rows[0].count;
it('two pending files reserve two runners, preserve renamed repository identity and do not dispatch on every tick', async () => {
  await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(2); expect(await counts()).toBe(2);
  expect(mockDispatches[0].repository).toContain('fixture/renamed');
  await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(2);
});
it('caps a large queue at five and includes other manually launched processors', async () => {
  mockDemand = 100;
  mockRemote = [{ id: 99, status: 'in_progress', conclusion: null, display_title: 'manual processor', head_sha: 'a'.repeat(40),
    path: '.github/workflows/backend-processor.yml', html_url: 'https://github.com/fixture/renamed/actions/runs/99' }];
  await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(4); expect(await counts()).toBe(4);
});
it('does not dispatch for an empty queue or an unavailable queue', async () => {
  mockDemand = 0; await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(0);
  mockQueueUnavailable = true; await expect(reconcileManagedWorkers()).rejects.toThrow('live processing queue');
  expect(mockDispatches).toHaveLength(0);
});
it('refreshes demand after GitHub work so a queue that drained does not launch idle runners', async () => {
  mockDemand = 10; mockQueueDrains = true;
  await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(0);
});
it('lost dispatch responses consume reserved slots and are never blindly retried', async () => {
  mockFailure = true; await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(2); expect(await counts()).toBe(2);
  await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(2); expect(await counts()).toBe(2);
});
it('a lower configured limit drains existing capacity without creating another run', async () => {
  await reconcileManagedWorkers(); await mockQuery('UPDATE nileframe_github_accounts SET worker_limit=1 WHERE id=\'22\'');
  mockDemand = 10; await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(2);
});
it('verified completion frees a slot and starts a replacement only while files remain', async () => {
  mockDemand = 1; await reconcileManagedWorkers();
  await mockQuery('INSERT INTO nileframe_processor_devices(id) VALUES($1)', [mockDispatches[0].reservation]);
  await mockQuery('INSERT INTO media(id,transcode_status) VALUES(\'unfinished\',\'processing\'),(\'already-ready\',\'ready\'),(\'other-run\',\'processing\')');
  await mockQuery('INSERT INTO nileframe_processor_assignments VALUES(\'unfinished\',$1),(\'already-ready\',$1),(\'other-run\',$2)', [mockDispatches[0].reservation, randomUUID()]);
  mockRemote = [{ id: 123, status: 'completed', conclusion: 'success', display_title: 'Nileframe processor ' + mockDispatches[0].reservation,
    path: '.github/workflows/managed-processor.yml', head_sha: 'a'.repeat(40), html_url: 'https://github.com/fixture/renamed/actions/runs/123' }];
  await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(2); expect(await counts()).toBe(1);
  expect((await mockQuery('SELECT count(*)::int AS count FROM nileframe_github_runs WHERE state=\'completed\'')).rows[0].count).toBe(1);
  expect((await mockQuery('SELECT id,transcode_status FROM media ORDER BY id')).rows).toEqual([
    { id: 'already-ready', transcode_status: 'ready' }, { id: 'other-run', transcode_status: 'processing' }, { id: 'unfinished', transcode_status: 'pending' },
  ]);
  expect((await mockQuery('SELECT media_id FROM nileframe_processor_assignments')).rows).toEqual([{ media_id: 'other-run' }]);
});
it('failed startup backs off instead of immediately replacing a broken run', async () => {
  mockDemand = 1; await reconcileManagedWorkers();
  mockRemote = [{ id: 123, status: 'completed', conclusion: 'failure', display_title: 'Nileframe processor ' + mockDispatches[0].reservation,
    path: '.github/workflows/managed-processor.yml', head_sha: 'a'.repeat(40), html_url: 'https://github.com/fixture/renamed/actions/runs/123' }];
  await reconcileManagedWorkers(); expect(mockDispatches).toHaveLength(1); expect(await counts()).toBe(0);
  expect((await mockQuery('SELECT failure_count FROM nileframe_github_accounts WHERE id=\'22\'')).rows[0].failure_count).toBe(1);
});
it('concurrent reconcilers share the same account reservation limit', async () => {
  // PGlite intentionally cannot model multi-connection lock scheduling.
  // tools/audit-managed-workers.mjs runs this case against real PostgreSQL.
  if (!mockPool) return;
  mockDemand = 100;
  await Promise.all(Array.from({ length: 12 }, () => reconcileManagedWorkers()));
  expect(mockDispatches).toHaveLength(5); expect(await counts()).toBe(5);
});
it('concurrent accounts reserve only the number of files waiting across the whole fleet', async () => {
  if (!mockPool) return;
  const secondOwner = randomUUID();
  await mockQuery('INSERT INTO auth_users VALUES($1,\'active\',\'admin\')', [secondOwner]);
  await mockQuery('INSERT INTO nileframe_github_accounts(id,owner,login,credential,enabled,worker_limit,provision_state) VALUES(\'33\',$1,\'fixture-two\',\'fixture\',true,5,\'ready\')', [secondOwner]);
  await mockQuery('INSERT INTO nileframe_github_repositories(id,account_id,full_name,branch,enabled,ready_sha,source_sha) VALUES(\'12\',\'33\',\'fixture-two/renamed\',\'main\',true,$1,\'source-head\')', ['a'.repeat(40)]);
  await Promise.all(Array.from({ length: 5 }, () => reconcileManagedWorkers()));
  expect(mockDispatches).toHaveLength(2); expect(await counts()).toBe(2);
});
it('revoking the owning administrator pauses dispatch and drains existing reservations', async () => {
  await reconcileManagedWorkers();
  await mockQuery('UPDATE auth_users SET role=\'user\' WHERE id=$1', [owner]);
  mockDemand = 50; await reconcileManagedWorkers();
  expect(mockDispatches).toHaveLength(2);
  expect((await mockQuery('SELECT enabled FROM nileframe_github_accounts WHERE id=\'22\'')).rows[0].enabled).toBe(false);
  expect((await mockQuery('SELECT count(*)::int AS count FROM nileframe_github_runs WHERE state=\'draining\'')).rows[0].count).toBe(2);
});

jest.mock('./configuration', () => ({ githubOAuthSettings: async () => ({ clientId: 'fixture-client', clientSecret: 'fixture-secret', webhookSecret: '', cronSecret: '', panelUrl: 'https://panel.example.test' }) }));
