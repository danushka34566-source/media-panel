/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { createStore, seedValues, redact, buildHashes, runtimeValues } from './store.cjs';
import { databaseOptions } from './bootstrap.cjs';
let db: PGlite;
let store: ReturnType<typeof createStore>;
const execute = async (sql: string, values?: any[]) => {
  const result = !values && sql.includes(';') ? (await db.exec(sql)).at(-1)! : await db.query(sql, values);
  return { rows: result.rows as any[] };
};
beforeAll(() => { db = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest(); });
beforeEach(async () => {
  await db.exec('DROP TABLE IF EXISTS panel_configuration;');
  store = createStore(execute, {});
});
afterAll(async () => { await db.close(); });
it('persists reference code visibility without deleting data or requiring a rebuild', async () => {
  const first = await store.read();
  expect(first.settings.PANEL_MEDIA_REFERENCE_CODES_ENABLED).toBe('1');
  const saved = await store.save(first.revision, { PANEL_MEDIA_REFERENCE_CODES_ENABLED: '0' });
  expect(buildHashes(saved.settings)).toEqual(buildHashes(first.settings));
  const restarted = await createStore(execute, {}).read();
  expect(restarted.settings.PANEL_MEDIA_REFERENCE_CODES_ENABLED).toBe('0');
  const enabled = await store.save(restarted.revision, { PANEL_MEDIA_REFERENCE_CODES_ENABLED: '1' });
  expect(enabled.settings.PANEL_MEDIA_REFERENCE_CODES_ENABLED).toBe('1');
});
it('persists glass mode across restarts without changing build settings', async () => {
  const first = await store.read();
  expect(first.settings.PANEL_HEADER_GLASS_ENABLED).toBe('1');
  const enabled = await store.save(first.revision, { PANEL_HEADER_GLASS_ENABLED: '1' });
  expect(runtimeValues((await createStore(execute, {}).read()).settings, {}).PANEL_HEADER_GLASS_ENABLED).toBe('1');
  expect(buildHashes(enabled.settings)).toEqual(buildHashes(first.settings));
  const disabled = await store.save(enabled.revision, { PANEL_HEADER_GLASS_ENABLED: '0' });
  expect((await createStore(execute, {}).read()).settings.PANEL_HEADER_GLASS_ENABLED).toBe('0');
  expect(buildHashes(disabled.settings)).toEqual(buildHashes(first.settings));
});
it('persists GitHub credentials and preserves masked secrets and explicit removal', async () => {
  const first = await store.read();
  const saved = await store.save(first.revision, { GITHUB_CLIENT_ID: 'saved-client', GITHUB_CLIENT_SECRET: 'private-github-fixture' });
  expect(buildHashes(saved.settings)).toEqual(buildHashes(first.settings));
  expect(redact(saved).values.GITHUB_CLIENT_ID).toBe('saved-client');
  expect(redact(saved).values.GITHUB_CLIENT_SECRET).toBe('');
  expect(JSON.stringify(redact(saved))).not.toContain('private-github-fixture');
  expect(redact(saved).configuredSecrets).toContain('GITHUB_CLIENT_SECRET');
  const kept = await store.save(saved.revision, { GITHUB_CLIENT_SECRET: '' });
  expect(kept.settings.GITHUB_CLIENT_SECRET).toBe('private-github-fixture');
  const cleared = await store.save(kept.revision, {}, ['GITHUB_CLIENT_SECRET']);
  expect((await createStore(execute, { GITHUB_CLIENT_SECRET: 'stale-env' }).read()).settings.GITHUB_CLIENT_SECRET).toBe('');
  expect(redact(cleared).configuredSecrets).not.toContain('GITHUB_CLIENT_SECRET');
});
it('imports optional scheduler secrets once and preserves explicit removal', async () => {
  store = createStore(execute, { CRON_SECRET: 'legacy-scheduler-fixture' });
  const first = await store.read();
  expect(first.settings.NILEFRAME_WORKER_CRON_SECRET).toBe('legacy-scheduler-fixture');
  expect(redact(first).configuredSecrets).toContain('NILEFRAME_WORKER_CRON_SECRET');
  const cleared = await store.save(first.revision, {}, ['NILEFRAME_WORKER_CRON_SECRET']);
  expect(buildHashes(cleared.settings)).toEqual(buildHashes(first.settings));
  const restarted = await createStore(execute, { CRON_SECRET: 'stale-scheduler-fixture' }).read();
  expect(restarted.settings.NILEFRAME_WORKER_CRON_SECRET).toBe('');
});
it('excludes retired header settings and preserves the site description alias', () => {
  const values = seedValues({ NEXT_PUBLIC_NAV_TITLE: 'Retired title',
    NEXT_PUBLIC_NAV_CAPTION: 'Retired caption', NEXT_PUBLIC_SITE_DESCRIPTION: 'Library description' });
  expect(values).not.toHaveProperty('NEXT_PUBLIC_NAV_TITLE');
  expect(values).not.toHaveProperty('NEXT_PUBLIC_NAV_CAPTION');
  expect(values.NEXT_PUBLIC_META_DESCRIPTION).toBe('Library description');
});
it('bootstraps once without requiring an auth secret and protects the table', async () => {
  const first = await store.read();
  expect(first.settings.AUTH_SECRET.length).toBeGreaterThanOrEqual(64);
  expect(first.revision).toBe(0);
  expect(first.completed_at).toBeNull();
  expect((await createStore(execute, { AUTH_SECRET: 'new-environment-secret' }).read()).settings.AUTH_SECRET).toBe(first.settings.AUTH_SECRET);
  expect((await execute("SELECT relrowsecurity FROM pg_class WHERE relname='panel_configuration'")).rows[0].relrowsecurity).toBe(true);
  expect(JSON.stringify(redact(first))).not.toContain(first.settings.AUTH_SECRET);
});
it('imports canonical values and legacy aliases once, preserving explicit clears', async () => {
  store = createStore(execute, { AUTH_SECRET: 'existing-secret', NEXT_PUBLIC_SITE_TITLE: 'Legacy library',
    RESEND_API_KEY: 'legacy-mail-key', RESEND_FROM: 'Library <mail@example.com>', AUTH_GOOGLE_ID: 'google-id', AUTH_GOOGLE_SECRET: 'google-key' });
  const first = await store.read();
  expect(first.settings).toMatchObject({ AUTH_SECRET: 'existing-secret', NEXT_PUBLIC_META_TITLE: 'Legacy library',
    RESEND_FROM_EMAIL: 'Library <mail@example.com>', PANEL_EMAIL_ENABLED: '1', PANEL_GOOGLE_ENABLED: '1' });
  const saved = await store.save(first.revision, { PANEL_EMAIL_ENABLED: '0' }, ['RESEND_API_KEY']);
  const restarted = await createStore(execute, { RESEND_API_KEY: 'old-key', AUTH_SECRET: 'different' }).read();
  expect(restarted.settings.RESEND_API_KEY).toBe('');
  expect(restarted.settings.AUTH_SECRET).toBe('existing-secret');
  expect(redact(saved).configuredSecrets).not.toContain('RESEND_API_KEY');
});
it('retains masked credentials and rejects stale or unsupported writes', async () => {
  let row = await store.read();
  row = await store.save(row.revision, { RESEND_API_KEY: 'private-mail-key' });
  const saved = await store.save(row.revision, { RESEND_API_KEY: '', NEXT_PUBLIC_META_TITLE: 'Updated' });
  expect(saved.settings.RESEND_API_KEY).toBe('private-mail-key');
  expect(JSON.stringify(redact(saved))).not.toContain('private-mail-key');
  expect(redact(saved).configuredSecrets).toContain('RESEND_API_KEY');
  await expect(store.save(row.revision, {})).rejects.toThrow('another session');
  await expect(store.save(saved.revision, { AUTH_SECRET: 'replace' })).rejects.toThrow('Invalid');
  await expect(store.save(saved.revision, { DATABASE_URL: 'replace' })).rejects.toThrow('Invalid');
  await expect(store.save(saved.revision, {}, ['AUTH_SECRET'])).rejects.toThrow('Invalid');
});
it('detects concurrent changes, validates providers and only tracks build settings', async () => {
  const row = await store.read();
  const results = await Promise.allSettled([store.save(row.revision, { NEXT_PUBLIC_META_TITLE: 'A' }), store.save(row.revision, { NEXT_PUBLIC_META_TITLE: 'B' })]);
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  const current = await store.read();
  await expect(store.save(current.revision, { PANEL_GOOGLE_ENABLED: '1' })).rejects.toThrow('Complete the Google');
  await expect(store.save(current.revision, { NEXT_PUBLIC_IMAGE_QUALITY: '101' })).rejects.toThrow('Display image quality');
  await expect(store.save(current.revision, { NEXT_PUBLIC_DOMAIN: 'https://user:pass@example.com' })).rejects.toThrow('Panel URL');
  expect(buildHashes({ ...row.settings, RESEND_API_KEY: 'changed' })).toEqual(buildHashes(row.settings));
  expect(buildHashes({ ...row.settings, NEXT_PUBLIC_META_TITLE: 'changed' })).not.toEqual(buildHashes(row.settings));
});
it('requires a panel URL and complete storage before finishing, without making optional providers required', async () => {
  const first = await store.read();
  await expect(store.save(0, {}, [], true)).rejects.toThrow('panel URL');
  await expect(store.save(0, { NEXT_PUBLIC_DOMAIN: 'panel.example.com' }, [], true)).rejects.toThrow('storage');
  const saved = await store.save(0, { NEXT_PUBLIC_DOMAIN: 'panel.example.com', DRIVE_STORAGE_BASE_URL: 'https://drive.example.com',
    NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID: 'fixture', NEXT_PUBLIC_DRIVE_STORAGE_BUCKET: 'media', DRIVE_STORAGE_API_KEY: 'fixture-key' }, [], true);
  expect(saved.completed_at).toBeTruthy();
  expect(saved.settings.AUTH_SECRET).toBe(first.settings.AUTH_SECRET);
});
it('accepts the single canonical URL and preserves legacy TLS behavior while honoring explicit TLS modes', () => {
  expect(databaseOptions({ DATABASE_URL: 'postgres://fixture:fixture@localhost/test?sslmode=disable' }).ssl).toBe(false);
  expect(databaseOptions({ POSTGRES_URL: 'postgres://fixture:fixture@test.neon.tech/test?sslmode=require' }).ssl).toEqual({ rejectUnauthorized: true });
  expect(databaseOptions({ DATABASE_URL: 'postgres://fixture:fixture@db.test.supabase.co/test?sslmode=verify-full' }).ssl).toEqual({ rejectUnauthorized: true });
  expect(seedValues({ NEXTAUTH_SECRET: 'legacy' }).AUTH_SECRET).toBe('legacy');
});

it('keeps credentials paired with the active storage destination during rolling deployments', async () => {
  let row = await store.read();
  row = await store.save(row.revision, { DRIVE_STORAGE_BASE_URL: 'https://old.example.com',
    NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID: 'old-project', NEXT_PUBLIC_DRIVE_STORAGE_BUCKET: 'media', DRIVE_STORAGE_API_KEY: 'old-key' });
  const oldBuild = { ...row.settings };
  row = await store.save(row.revision, { DRIVE_STORAGE_BASE_URL: 'https://new.example.com',
    NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID: 'new-project', DRIVE_STORAGE_API_KEY: 'new-key' });
  expect(runtimeValues(row.settings, oldBuild).DRIVE_STORAGE_API_KEY).toBe('old-key');
  expect(runtimeValues(row.settings, row.settings).DRIVE_STORAGE_API_KEY).toBe('new-key');
  row = await store.save(row.revision, { DRIVE_STORAGE_API_KEY: 'rotated-key' });
  expect(runtimeValues(row.settings, row.settings).DRIVE_STORAGE_API_KEY).toBe('rotated-key');
  expect(runtimeValues(row.settings, oldBuild).DRIVE_STORAGE_API_KEY).toBe('old-key');
  expect(JSON.stringify(redact(row))).not.toContain('old-key');
  expect(JSON.stringify(redact(row))).not.toContain('rotated-key');
  expect(runtimeValues(row.settings, { ...oldBuild, DRIVE_STORAGE_BASE_URL: 'https://unknown.example.com' }).DRIVE_STORAGE_API_KEY).toBe('');
});
