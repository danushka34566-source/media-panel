/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { createUser, createVerificationCode, ensureAuthTables, findUserById, updateUser, upsertGoogleUser, verifyCode, verifyPassword } from './users';
import { getPendingRegistrations, reviewRegistrations } from './registration-approvals';
import { getSiteAccessSettings, saveSiteAccessSettings } from './site-access';
import { SITE_ACCESS_SETTINGS_DEFAULTS } from './site-access-schema';

let mockDb: PGlite;
const mockQuery = async (text: string, values?: unknown[]) => {
  const result = !values && text.includes(';') ? (await mockDb.exec(text)).at(-1)! : await mockDb.query(text, values);
  return { rows: result.rows ?? [], rowCount: result.affectedRows ?? result.rows?.length ?? 0 };
};
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string, unknown[]?]) => mockQuery(...args),
  withPostgresTransaction: async (run: (client: unknown) => Promise<unknown>) => {
    await mockDb.exec('BEGIN');
    try { const result = await run({ query: mockQuery }); await mockDb.exec('COMMIT'); return result; }
    catch (error) { await mockDb.exec('ROLLBACK'); throw error; }
  },
}));
let adminId: string;
const password = 'FixturePassword123';
const register = (email: string) => createUser({ name: 'Alex Morgan', firstName: 'Alex', lastName: 'Morgan', email, password, selfRegistration: true });
const enableApproval = () => saveSiteAccessSettings({ ...SITE_ACCESS_SETTINGS_DEFAULTS, registrationApprovalRequired: true });
beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await ensureAuthTables();
  adminId = (await createUser({ name: 'Panel Owner', email: 'owner@example.test', role: 'superadmin', emailVerified: true })).id;
});
afterAll(async () => { await mockDb.close(); });
beforeEach(async () => {
  await mockDb.exec("DELETE FROM auth_users WHERE role='user'");
  await saveSiteAccessSettings(SITE_ACCESS_SETTINGS_DEFAULTS);
});

it('keeps password registrations inactive through email verification until approved', async () => {
  await enableApproval();
  const user = await register('pending@example.test');
  expect(user).toMatchObject({ status: 'disabled', registrationApproval: 'pending', emailVerified: false });
  const code = await createVerificationCode(user.id, user.email, 'signup');
  await mockDb.exec('UPDATE auth_verification_codes SET delivery_pending=false');
  expect(await verifyCode(user.email, code, 'signup')).toBe(user.id);
  await updateUser(user.id, { emailVerified: true });
  expect((await findUserById(user.id))?.status).toBe('disabled');
  await expect(verifyPassword(user.email, 'WrongPassword123')).resolves.toBeUndefined();
  await expect(verifyPassword(user.email, password)).rejects.toThrow(/approval/);
  expect(await reviewRegistrations(adminId, 'approve', user.id)).toBe(1);
  await expect(verifyPassword(user.email, password)).resolves.toMatchObject({ id: user.id, status: 'active' });
});

it('does not skip email verification when approving an unverified account', async () => {
  await enableApproval();
  const user = await register('unverified@example.test');
  await reviewRegistrations(adminId, 'approve', user.id);
  expect((await findUserById(user.id))?.emailVerified).toBe(false);
  await expect(verifyPassword(user.email, password)).resolves.toBeUndefined();
});

it('applies the same approval policy to new Google accounts and preserves existing accounts', async () => {
  const existing = await createUser({ name: 'Existing User', email: 'existing@example.test', password, emailVerified: true });
  await enableApproval();
  const google = await upsertGoogleUser({ googleSub: 'fixture-google', email: 'google@example.test', name: 'Google Person' });
  expect(google).toMatchObject({ status: 'disabled', registrationApproval: 'pending', emailVerified: true, googleLinked: true });
  expect((await findUserById(existing.id))?.status).toBe('active');
  expect((await getPendingRegistrations()).total).toBe(1);
  await reviewRegistrations(adminId, 'approve', google.id);
  expect((await findUserById(google.id))?.status).toBe('active');
});

it('rejects individuals and bulk reviews only waiting registrations, with idempotent decisions', async () => {
  const disabled = await createUser({ name: 'Disabled User', email: 'disabled@example.test', status: 'disabled' });
  await enableApproval();
  const first = await register('first@example.test');
  await register('second@example.test');
  await register('third@example.test');
  expect(await reviewRegistrations(adminId, 'reject', first.id)).toBe(1);
  expect(await reviewRegistrations(adminId, 'approve', first.id)).toBe(0);
  expect(await reviewRegistrations(adminId, 'approve')).toBe(2);
  expect((await findUserById(first.id))?.registrationApproval).toBe('rejected');
  expect((await findUserById(disabled.id))?.status).toBe('disabled');
  expect((await getPendingRegistrations()).total).toBe(0);
});

it('keeps approval enabled until every pending request is reviewed', async () => {
  await enableApproval(); await register('waiting@example.test');
  await expect(saveSiteAccessSettings(SITE_ACCESS_SETTINGS_DEFAULTS)).rejects.toThrow(/Review the pending/);
  expect((await getSiteAccessSettings()).registrationApprovalRequired).toBe(true);
  await reviewRegistrations(adminId, 'reject');
  await saveSiteAccessSettings(SITE_ACCESS_SETTINGS_DEFAULTS);
  expect((await getSiteAccessSettings()).registrationApprovalRequired).toBe(false);
  expect((await register('automatic@example.test')).registrationApproval).toBeUndefined();
});

it('rechecks current policy inside registration instead of trusting an older settings cache', async () => {
  await mockDb.exec("INSERT INTO site_access_configuration(key,value) VALUES('registrationApprovalRequired','true') ON CONFLICT(key) DO UPDATE SET value='true'");
  expect((await register('fresh-policy@example.test')).registrationApproval).toBe('pending');
  await mockDb.exec("UPDATE site_access_configuration SET value='false' WHERE key='newRegistrationsEnabled'");
  await expect(register('closed@example.test')).rejects.toThrow(/registrations are disabled/);
  await expect(upsertGoogleUser({ googleSub: 'closed-google', email: 'closed-google@example.test', name: 'Closed Google' })).rejects.toThrow(/registrations are disabled/);
});

it('denies ordinary users and prevents activating pending accounts through ordinary edits', async () => {
  const actor = await createUser({ name: 'Ordinary User', email: 'ordinary@example.test' });
  await enableApproval(); const target = await register('target@example.test');
  await expect(reviewRegistrations(actor.id, 'approve', target.id)).rejects.toThrow('Unauthorized');
  await expect(updateUser(target.id, { status: 'active' })).rejects.toMatchObject({ code: '23514' });
  expect((await findUserById(target.id))?.status).toBe('disabled');
});

it('leaves accounts arriving after a bulk review snapshot waiting for their own decision', async () => {
  await enableApproval();
  await register('reviewed-batch@example.test');
  const snapshot = await getPendingRegistrations();
  const later = await register('later-arrival@example.test');
  await mockDb.query("UPDATE auth_users SET created_at=$1::timestamptz + interval '1 second' WHERE id=$2", [snapshot.reviewBefore, later.id]);
  expect(await reviewRegistrations(adminId, 'approve', undefined, snapshot.reviewBefore)).toBe(1);
  expect((await getPendingRegistrations()).users.map(user => user.id)).toEqual([later.id]);
});
