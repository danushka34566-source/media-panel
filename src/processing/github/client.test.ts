/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { managedWorkerSchema } from './schema';
import { discoverRepositories, encryptGithubCredential, github, githubToken, synchronizeRepository } from './client';
import type { Account, SavedRepository } from './store';
import { SOURCE_ID } from './policy';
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
jest.mock('@/access/enrollment', () => ({ sealAccessData: (value: unknown) => JSON.stringify(value), unsealAccessData: (value: string) => JSON.parse(value) }));
const owner = randomUUID(), originalFetch = global.fetch;
const account: Account = { id: '22', owner, login: 'fixture', credential: '', enabled: false, worker_limit: 2, error: null };
const repo = { id: 11, owner: { id: 22 }, full_name: 'fixture/renamed-copy', default_branch: 'main', fork: true, source: { id: Number(SOURCE_ID) } };
beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest(); await mockDb.exec(managedWorkerSchema);
}, 30000);
beforeEach(async () => {
  await mockDb.exec('TRUNCATE nileframe_github_runs,nileframe_github_repositories,nileframe_github_accounts');
  await mockQuery('INSERT INTO nileframe_github_accounts(id,owner,login,credential) VALUES($1,$2,$3,$4)',
    [account.id, owner, account.login, encryptGithubCredential(account.id, { token: 'fixture-token' })]);
  delete process.env.NILEFRAME_GITHUB_WEBHOOK_SECRET;
});
afterAll(async () => { global.fetch = originalFetch; await mockDb.close(); });
const response = (value: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
it('renamed and duplicate forks are discovered without overwriting an explicit repository choice', async () => {
  global.fetch = jest.fn(async input => {
    const url = new URL(String(input));
    if (url.pathname === '/user') return response({ id: 22, login: 'fixture' });
    if (url.pathname === '/user/repos') return response([repo, { ...repo, id: 12, full_name: 'fixture/second-copy' }]);
    if (url.pathname === '/repositories/11') return response(repo);
    if (url.pathname === '/repositories/12') return response({ ...repo, id: 12, full_name: 'fixture/second-copy' });
    throw new Error('Unexpected fixture request');
  });
  const found = await discoverRepositories(account, true);
  expect(found.complete).toBe(true); expect(found.repositories).toHaveLength(2);
  expect(found.repositories.every(repo => !repo.enabled)).toBe(true);
  await mockQuery('UPDATE nileframe_github_repositories SET enabled=true WHERE id=\'12\'');
  await discoverRepositories(account, true);
  expect((await mockQuery('SELECT id FROM nileframe_github_repositories WHERE enabled')).rows).toEqual([{ id: '12' }]);
  expect(jest.mocked(global.fetch).mock.calls.some(([url]) => String(url).endsWith('/forks'))).toBe(false);
});
it('forks the full canonical project only after completed discovery finds no compatible repository', async () => {
  global.fetch = jest.fn(async input => {
    const url = new URL(String(input));
    if (url.pathname === '/user') return response({ id: 22, login: 'fixture' });
    if (url.pathname === '/user/repos') return response([]);
    if (url.pathname === '/repositories/' + SOURCE_ID) return response({ ...repo, id: Number(SOURCE_ID), full_name: 'iamnadith/nileframe' });
    if (url.pathname === '/repos/fixture/nileframe') return response({}, 404);
    if (url.pathname === '/repos/iamnadith/nileframe/forks') return response(repo, 202);
    throw new Error('Unexpected fixture request');
  });
  const found = await discoverRepositories(account, true);
  expect(found.complete).toBe(true); expect(found.repositories[0]).toMatchObject({ id: '11', enabled: true });
});
it('persists discovery progress rather than forking after an incomplete first page', async () => {
  global.fetch = jest.fn(async input => {
    const url = new URL(String(input));
    if (url.pathname === '/user') return response({ id: 22, login: 'fixture' });
    if (url.pathname === '/user/repos') return response(url.searchParams.get('page') === '1'
      ? Array.from({ length: 20 }, (_, index) => ({ ...repo, id: 100 + index, full_name: 'fixture/copy-' + index })) : [repo]);
    if (url.pathname.startsWith('/repositories/')) return response({ ...repo, id: Number(url.pathname.split('/').at(-1)) });
    throw new Error('Unexpected fixture request');
  });
  expect((await discoverRepositories(account, true)).complete).toBe(false);
  expect((await mockQuery('SELECT discovery_page FROM nileframe_github_accounts WHERE id=\'22\'')).rows[0].discovery_page).toBe(2);
  expect((await discoverRepositories(account, true)).repositories).toHaveLength(21);
  expect(jest.mocked(global.fetch).mock.calls.some(([url]) => String(url).endsWith('/forks'))).toBe(false);
});
it('resolves a renamed canonical source by ID and preserves an unrelated same-named repository', async () => {
  let forkName = '';
  global.fetch = jest.fn(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === '/user') return response({ id: 22, login: 'fixture' });
    if (path === '/user/repos') return response([]);
    if (path === '/repositories/' + SOURCE_ID) return response({ ...repo, id: Number(SOURCE_ID), full_name: 'publisher/renamed-project' });
    if (path === '/repos/fixture/renamed-project') return response({ id: 999, owner: { id: 22 }, full_name: 'fixture/renamed-project', default_branch: 'main' });
    if (path === '/repos/fixture/renamed-project-copy-22-1') return response({}, 404);
    if (path === '/repos/publisher/renamed-project/forks') {
      forkName = JSON.parse(String(init?.body)).name;
      return response({ ...repo, full_name: 'fixture/' + forkName }, 202);
    }
    throw new Error('Unexpected fixture request');
  });
  const found = await discoverRepositories(account, true);
  expect(forkName).toBe('renamed-project-copy-22-1');
  expect(found.repositories[0].full_name).toBe('fixture/' + forkName);
  expect(jest.mocked(global.fetch).mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
});
it('rotates expiring tokens and rejects ciphertext copied from another account', async () => {
  await mockQuery('UPDATE nileframe_github_accounts SET credential=$2 WHERE id=$1', [account.id,
    encryptGithubCredential(account.id, { token: 'old-fixture', refresh: 'old-refresh', expires: Date.now() - 1 })]);
  global.fetch = jest.fn(async () => response({ access_token: 'new-fixture', refresh_token: 'new-refresh', expires_in: 28800 }));
  expect(await githubToken(account)).toBe('new-fixture');
  const saved = (await mockQuery('SELECT credential FROM nileframe_github_accounts WHERE id=\'22\'')).rows[0].credential;
  expect(JSON.parse(String(saved))).toMatchObject({ purpose: 'github-workers', account: '22', token: 'new-fixture', refresh: 'new-refresh' });
  await mockQuery('UPDATE nileframe_github_accounts SET credential=$2 WHERE id=$1', [account.id, encryptGithubCredential('999', { token: 'wrong-account' })]);
  await expect(githubToken(account)).rejects.toThrow('identity mismatch');
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
it('rate-limit errors explain permissions without including GitHub response content or tokens', async () => {
  global.fetch = jest.fn(async () => response({ message: 'sensitive-provider-body' }, 403));
  await expect(github('private-fixture-token', '/user')).rejects.toThrow('rate limits');
  await expect(github('private-fixture-token', '/user')).rejects.not.toThrow('private-fixture-token');
});
it('synchronizes only processor paths with a non-forced ref update and never copies an env file', async () => {
  await mockQuery('INSERT INTO nileframe_github_repositories(id,account_id,full_name,branch,enabled) VALUES(\'11\',\'22\',$1,\'main\',true)', [repo.full_name]);
  const requests: { path: string; method: string; body: any }[] = [];
  global.fetch = jest.fn(async (input, init) => {
    const path = new URL(String(input)).pathname, method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined; requests.push({ path, method, body });
    if (path === '/repositories/11') return response(repo);
    if (path === '/repositories/' + SOURCE_ID) return response({ ...repo, id: Number(SOURCE_ID), full_name: 'iamnadith/nileframe' });
    if (path.endsWith('/commits/main')) return response({ sha: 'source-head', commit: { tree: { sha: 'source-tree' } } });
    if (path.endsWith('/git/ref/heads/main')) return response({ object: { sha: 'target-head' } });
    if (path.endsWith('/git/commits/target-head')) return response({ tree: { sha: 'target-tree' } });
    if (path.endsWith('/git/trees/target-tree')) return response({ sha: 'target-tree', tree: [] });
    if (path.endsWith('/git/trees/source-tree')) return response({ sha: 'source-tree', tree: [
      { type: 'blob', path: '.github/workflows/managed-processor.yml', mode: '100644', sha: 'workflow-blob' },
      { type: 'blob', path: 'workers/backend-processor/src/index.ts', mode: '100644', sha: 'processor-blob' },
      { type: 'blob', path: 'workers/backend-processor/.env', mode: '100644', sha: 'secret-blob' },
      { type: 'blob', path: 'src/unrelated.ts', mode: '100644', sha: 'unrelated-blob' },
    ] });
    if (path.includes('/git/blobs/') && method === 'GET') return response({ content: Buffer.from('fixture-source').toString('base64') });
    if (path.endsWith('/git/blobs') && method === 'POST') return response({ sha: 'copied-blob' });
    if (path.endsWith('/git/trees') && method === 'POST') return response({ sha: 'new-tree' });
    if (path.endsWith('/git/commits')) return response({ sha: 'synced-head' });
    if (method === 'PATCH' || method === 'PUT') return response(null, 204);
    throw new Error('Unexpected fixture request');
  });
  await synchronizeRepository(account, { ...repo, id: '11', account_id: '22', branch: 'main', enabled: true, ready_sha: null } as SavedRepository);
  expect(requests.some(request => request.path.includes('secret-blob'))).toBe(false);
  const tree = requests.find(request => request.path.endsWith('/git/trees') && request.method === 'POST')!.body;
  expect(tree.base_tree).toBe('target-tree');
  expect(tree.tree.map((entry: any) => entry.path)).toEqual(['.github/workflows/managed-processor.yml', 'workers/backend-processor/src/index.ts']);
  expect(requests.find(request => request.method === 'PATCH')!.body.force).toBe(false);
  expect((await mockQuery('SELECT ready_sha FROM nileframe_github_repositories WHERE id=\'11\'')).rows[0].ready_sha).toBe('synced-head');
});

jest.mock('./configuration', () => ({ githubOAuthSettings: async () => ({ clientId: 'fixture-client', clientSecret: 'fixture-secret', webhookSecret: '', cronSecret: '', panelUrl: 'https://panel.example.test' }) }));
