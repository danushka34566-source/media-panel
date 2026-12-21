/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { exchangeRunIdentity, authenticateManagedRun } from './identity';
import { managedWorkerSchema } from './schema';
import { processorDeviceSchema } from '../../../workers/backend-orchestrator/src/device-schema.mjs';
let mockDb: PGlite;
const mockQuery = async (text: string, params?: unknown[]) => {
  const result = !params && text.includes(';') ? (await mockDb.exec(text)).at(-1)! : await mockDb.query(text, params);
  return { rows: result.rows as Record<string, unknown>[], rowCount: result.rows.length || result.affectedRows || 0 };
};
jest.mock('@/platforms/postgres', () => ({ query: (...args: [string, unknown[]?]) => mockQuery(...args),
  withPostgresTransaction: async (callback: (client: unknown) => Promise<unknown>) => {
    await mockDb.exec('BEGIN');
    try { const value = await callback({ query: mockQuery }); await mockDb.exec('COMMIT'); return value; }
    catch (error) { await mockDb.exec('ROLLBACK'); throw error; }
  } }));
jest.mock('./store', () => ({ ensureManagedWorkers: async () => {} }));
jest.mock('./security', () => ({ managedPanelOrigin: () => 'https://panel.example.test' }));
jest.mock('@/access/enrollment', () => ({ sealAccessData: (value: unknown) => JSON.stringify(value), unsealAccessData: (value: string) => JSON.parse(value) }));
let mockClaims: Record<string, string>;
jest.mock('./oidc', () => ({ verifyRunJwt: async () => ({ payload: mockClaims }) }));
const owner = randomUUID(), id = randomUUID(), sha = 'a'.repeat(40);
beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await mockDb.exec(`CREATE TABLE auth_users(id uuid PRIMARY KEY,status text,role text);${processorDeviceSchema}${managedWorkerSchema}`);
}, 30000);
beforeEach(async () => {
  await mockDb.exec('TRUNCATE nileframe_github_runs,nileframe_github_repositories,nileframe_github_accounts,nileframe_processor_assignments,nileframe_processor_devices,auth_users');
  await mockQuery('INSERT INTO auth_users VALUES($1,\'active\',\'admin\')', [owner]);
  await mockQuery('INSERT INTO nileframe_github_accounts(id,owner,login,credential,enabled) VALUES(\'22\',$1,\'fixture\',\'fixture\',true)', [owner]);
  await mockQuery('INSERT INTO nileframe_github_repositories(id,account_id,full_name,branch,enabled) VALUES(\'11\',\'22\',\'fixture/copy\',\'main\',true)');
  await mockQuery(`INSERT INTO nileframe_github_runs(id,account_id,repository_id,repository_name,branch,sha,state,dispatch_attempted_at)
    VALUES($1,'22','11','fixture/copy','main',$2,'uncertain',now())`, [id, sha]);
  mockClaims = { repository_id: '11', repository: 'fixture/copy', repository_owner_id: '22', actor_id: '22', ref: 'refs/heads/main',
    sha, workflow_ref: 'fixture/copy/.github/workflows/managed-processor.yml@refs/heads/main', event_name: 'workflow_dispatch', run_id: '123', run_attempt: '1' };
});
afterAll(async () => { await mockDb.close(); });
it('exchanges one reserved run for one scoped device and replays the exact receipt', async () => {
  const first = await exchangeRunIdentity(id, 'fixture-verified-by-boundary');
  expect(first.processorId).toBe(id); expect(first.credential).toMatch(/^[\w-]{43}$/);
  expect(await exchangeRunIdentity(id, 'fixture-verified-by-boundary')).toEqual(first);
  expect((await mockQuery('SELECT count(*)::int AS count FROM nileframe_processor_devices')).rows[0].count).toBe(1);
  expect(await authenticateManagedRun(first.credential)).toMatchObject({ id, owner, managed: true, mayClaim: true });
  // No Dashboard connector settings exist in this fixture.
  await mockQuery('UPDATE nileframe_github_accounts SET enabled=false WHERE id=\'22\'');
  expect(await authenticateManagedRun(first.credential)).toMatchObject({ mayClaim: false });
});
it('rejects another run, a rerun attempt, a revoked owner and expired credentials', async () => {
  const first = await exchangeRunIdentity(id, 'fixture-verified-by-boundary');
  mockClaims.run_id = '999'; await expect(exchangeRunIdentity(id, 'fixture')).rejects.toThrow('identity');
  mockClaims.run_id = '123'; mockClaims.run_attempt = '2'; await expect(exchangeRunIdentity(id, 'fixture')).rejects.toThrow('identity');
  await mockQuery('UPDATE auth_users SET status=\'disabled\' WHERE id=$1', [owner]);
  expect(await authenticateManagedRun(first.credential)).toBeNull();
  await mockQuery('UPDATE auth_users SET status=\'active\' WHERE id=$1', [owner]);
  await mockQuery('UPDATE nileframe_github_runs SET expires_at=now()-interval \'1 second\' WHERE id=$1', [id]);
  expect(await authenticateManagedRun(first.credential)).toBeNull();
});
