/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { createWebSession, ensureWebSessionTables, getWebIdleTimeout, readWebSession,
  recordWebSessionActivity, revokeWebSession, setWebIdleTimeout } from './web-sessions';

let mockDb: PGlite;
let mockTail: Promise<unknown> = Promise.resolve();
const mockQuery = async (sql: string, params?: unknown[]) => !params && sql.includes(';')
  ? (await mockDb.exec(sql)).at(-1)! : mockDb.query(sql, params);
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string, unknown[]?]) => {
    const next = mockTail.then(() => mockQuery(...args)); mockTail = next.catch(() => undefined); return next;
  },
  withPostgresTransaction: (callback: (client: { query: typeof mockQuery }) => Promise<unknown>) => {
    const next = mockTail.then(async () => {
      await mockDb.exec('BEGIN');
      try { const result = await callback({ query: mockQuery }); await mockDb.exec('COMMIT'); return result; }
      catch (error) { await mockDb.exec('ROLLBACK'); throw error; }
    }); mockTail = next.catch(() => undefined); return next;
  },
}));
jest.mock('./users', () => ({ ensureAuthTables: async () => undefined }));
const alice = randomUUID(), bob = randomUUID();
let migratedExpiredSession: Awaited<ReturnType<typeof readWebSession>>;
let migratedPolicy: Awaited<ReturnType<typeof readWebSession>>;
beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await mockDb.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
    ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO anon,authenticated;
    CREATE TABLE auth_users(id UUID PRIMARY KEY);`);
  await mockDb.query('INSERT INTO auth_users VALUES($1),($2)', [alice,bob]);
  // Exercise the additive migration using an older activity-only session table.
  await mockDb.exec(`CREATE TABLE auth_web_session_preferences(user_id UUID PRIMARY KEY REFERENCES auth_users(id),
      idle_timeout_minutes INTEGER NOT NULL CHECK (idle_timeout_minutes BETWEEN 5 AND 30));
    CREATE TABLE auth_web_sessions(id UUID PRIMARY KEY,user_id UUID REFERENCES auth_users(id),
      created_at TIMESTAMPTZ DEFAULT now(),last_activity_at TIMESTAMPTZ DEFAULT now(),expires_at TIMESTAMPTZ NOT NULL);`);
  const legacy=randomUUID();
  await mockDb.query('INSERT INTO auth_web_session_preferences VALUES($1,30)',[alice]);
  await mockDb.query('INSERT INTO auth_web_session_preferences VALUES($1,20)',[bob]);
  await mockDb.query("INSERT INTO auth_web_sessions VALUES($1,$2,now()-interval '2 hours',now()-interval '21 minutes',now()+interval '1 day')",[legacy,alice]);
  const activeLegacy=randomUUID();
  await mockDb.query("INSERT INTO auth_web_sessions VALUES($1,$2,now()-interval '2 hours',now()-interval '10 minutes',now()+interval '1 day')",[activeLegacy,bob]);
  await ensureWebSessionTables();
  migratedExpiredSession=await readWebSession(legacy,alice);
  migratedPolicy=await readWebSession(activeLegacy,bob);
}, 30000);
beforeEach(async () => { await mockDb.exec('TRUNCATE auth_web_sessions,auth_web_session_preferences'); });
afterAll(async () => { await mockDb.close(); });

it('migrates existing activity records without granting an expired login a longer lifetime',()=>{
  expect(migratedExpiredSession).toBeUndefined();
  expect(migratedPolicy?.idleTimeoutMinutes).toBe(15);
  expect(migratedPolicy!.idleExpiresAt!-migratedPolicy!.lastActivityAt).toBe(15*60_000);
});

it('creates a fresh session with the default inactivity policy and a fixed three-day limit', async () => {
  const id = await createWebSession(alice);
  const value = (await readWebSession(id,alice))!;
  expect(value.idleTimeoutMinutes).toBe(15);
  expect(value.expiresAt-value.createdAt).toBe(3*86400_000);
  expect(await readWebSession(id,bob)).toBeUndefined();
});
it('does not renew inactivity by reading or polling and never revives an idle session', async () => {
  const id = await createWebSession(alice);
  await mockDb.query("UPDATE auth_web_sessions SET created_at=now()-interval '2 hours', last_activity_at=now()-interval '21 minutes',idle_expires_at=now()-interval '1 minute' WHERE id=$1", [id]);
  expect(await readWebSession(id,alice)).toBeUndefined();
  expect(await recordWebSessionActivity(id,alice,0)).toBeUndefined();
  await setWebIdleTimeout(alice,30);
  expect(await readWebSession(id,alice)).toBeUndefined();
  expect(await recordWebSessionActivity(id,alice,0)).toBeUndefined();
  await setWebIdleTimeout(alice,0);
  expect(await readWebSession(id,alice)).toBeUndefined();
});
it('never renews the absolute deadline even when the user remains active', async () => {
  const id = await createWebSession(alice);
  const first = (await readWebSession(id,alice))!;
  const touched = (await recordWebSessionActivity(id,alice,0))!;
  expect(touched.expiresAt).toBe(first.expiresAt);
  await mockDb.query("UPDATE auth_web_sessions SET expires_at=now()-interval '1 second' WHERE id=$1",[id]);
  expect(await readWebSession(id,alice)).toBeUndefined();
  expect(await recordWebSessionActivity(id,alice,0)).toBeUndefined();
});
it('uses the real activity age and prevents out-of-order requests moving the clock backwards', async () => {
  const id = await createWebSession(alice);
  await mockDb.query("UPDATE auth_web_sessions SET created_at=now()-interval '2 minutes',last_activity_at=now()-interval '1 minute' WHERE id=$1",[id]);
  const late = (await recordWebSessionActivity(id,alice,10_000))!;
  expect(late.serverNow-late.lastActivityAt).toBeGreaterThanOrEqual(10_000);
  expect(late.serverNow-late.lastActivityAt).toBeLessThan(11_000);
  const newer = (await recordWebSessionActivity(id,alice,0))!;
  const older = (await recordWebSessionActivity(id,alice,30_000))!;
  expect(older.lastActivityAt).toBe(newer.lastActivityAt);
  expect(await recordWebSessionActivity(id,bob,0)).toBeUndefined();
  expect(await recordWebSessionActivity(id,alice,-1)).toBeUndefined();
});
it('applies per-user timeout changes to existing sessions without changing another user', async () => {
  const id = await createWebSession(alice);
  await setWebIdleTimeout(alice,30);
  expect(await getWebIdleTimeout(alice)).toBe(30);
  expect(await getWebIdleTimeout(bob)).toBe(15);
  await mockDb.query("UPDATE auth_web_sessions SET created_at=now()-interval '1 hour',last_activity_at=now()-interval '10 minutes' WHERE id=$1",[id]);
  expect(await readWebSession(id,alice)).toBeDefined();
  await setWebIdleTimeout(alice,5);
  expect(await readWebSession(id,alice)).toBeUndefined();
  await expect(setWebIdleTimeout(alice,31)).rejects.toThrow('Choose Disabled');
  await expect(setWebIdleTimeout(alice,4)).rejects.toThrow('Choose Disabled');
});
it.each([0,3,5,10,15,30])('persists the supported timeout %s through the migrated database constraint',async minutes=>{
  await setWebIdleTimeout(alice,minutes);
  const session=(await readWebSession(await createWebSession(alice),alice))!;
  expect(session.idleTimeoutMinutes).toBe(minutes);
  expect(session.idleExpiresAt!-session.lastActivityAt).toBe(minutes===0?3*86400_000:minutes*60_000);
});
it('disables inactivity expiry while preserving the absolute limit and revocation',async()=>{
  const id=await createWebSession(alice);
  await setWebIdleTimeout(alice,0);
  await mockDb.query("UPDATE auth_web_sessions SET created_at=now()-interval '2 days',last_activity_at=now()-interval '1 day' WHERE id=$1",[id]);
  const disabled=(await readWebSession(id,alice))!;
  expect(disabled.idleExpiresAt).toBe(disabled.expiresAt);
  expect((await recordWebSessionActivity(id,alice,0))?.expiresAt).toBe(disabled.expiresAt);
  await mockDb.query("UPDATE auth_web_sessions SET expires_at=now()-interval '1 second' WHERE id=$1",[id]);
  expect(await readWebSession(id,alice)).toBeUndefined();
  expect(await recordWebSessionActivity(id,alice,0)).toBeUndefined();
  const fresh=await createWebSession(alice);
  await revokeWebSession(fresh,alice);
  expect(await readWebSession(fresh,alice)).toBeUndefined();
});
it('rejects unsupported values at the database boundary too',async()=>{
  await expect(mockDb.query('INSERT INTO auth_web_session_preferences VALUES($1,20)',[alice])).rejects.toThrow();
});
it('revokes exactly one session and blocks later activity from in-flight requests', async () => {
  const first = await createWebSession(alice), second = await createWebSession(alice);
  await revokeWebSession(first,bob);
  expect(await readWebSession(first,alice)).toBeDefined();
  await revokeWebSession(first,alice);
  expect(await readWebSession(first,alice)).toBeUndefined();
  expect(await recordWebSessionActivity(first,alice,0)).toBeUndefined();
  expect(await readWebSession(second,alice)).toBeDefined();
});
it('protects session activity and preferences from public database roles', async () => {
  for (const role of ['anon','authenticated']) {
    const result=await mockDb.query<{ allowed: boolean }>("SELECT has_table_privilege($1,'auth_web_sessions','SELECT') OR has_table_privilege($1,'auth_web_session_preferences','SELECT') AS allowed",[role]);
    expect(result.rows[0].allowed).toBe(false);
  }
});

it('keeps activity and preference updates consistent when requests arrive together',async()=>{
  const id=await createWebSession(alice);
  const first=(await readWebSession(id,alice))!;
  await Promise.all([setWebIdleTimeout(alice,30),recordWebSessionActivity(id,alice,0),
    setWebIdleTimeout(alice,5),recordWebSessionActivity(id,alice,0)]);
  const final=(await readWebSession(id,alice))!;
  expect(final.idleTimeoutMinutes).toBe(5);
  expect(final.idleExpiresAt!-final.lastActivityAt).toBe(5*60_000);
  expect(final.expiresAt).toBe(first.expiresAt);
});
