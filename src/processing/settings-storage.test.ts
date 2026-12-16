/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { saveProcessingSettingsAction } from './settings-actions';
import { getProcessingSettings } from './settings';
import { getProcessingConnectionSettings } from './connection-settings';
import { PROCESSING_SETTINGS_DEFAULTS } from './settings-schema';

let mockDb: PGlite;
let mockAllowed = true;
const mockQuery = async (text: string, values?: unknown[]) => {
  const result = !values && text.includes(';') ? (await mockDb.exec(text)).at(-1)! : await mockDb.query(text, values);
  return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
};
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string, unknown[]?]) => mockQuery(...args),
  withPostgresTransaction: async (fn: (client: unknown) => Promise<unknown>) => {
    await mockDb.exec('BEGIN');
    try { const value = await fn({ query: mockQuery }); await mockDb.exec('COMMIT'); return value; }
    catch (error) { await mockDb.exec('ROLLBACK'); throw error; }
  },
}));
jest.mock('@/auth/server', () => ({ runAuthenticatedAdminServerAction: (fn: () => unknown, scope: string) => {
  if (!mockAllowed || scope !== 'manage-configuration') { return Promise.reject(new Error('Unauthorized')); }
  return fn();
} }));
jest.mock('@/app/config', () => ({}));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/app/path', () => ({ PATH_ADMIN_CONFIGURATION: '/admin/configuration' }));
const form = (overrides: Record<string, unknown> = {}) => {
  const data = new FormData();
  Object.entries({ ...PROCESSING_SETTINGS_DEFAULTS, ...overrides }).forEach(([key, value]) => {
    if (value !== false && value !== undefined) { data.set(key, String(value)); }
  });
  return data;
};
beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
});
afterAll(async () => { await mockDb.close(); });
beforeEach(async () => {
  mockAllowed = true;
  await saveProcessingSettingsAction({}, form({ orchestratorBaseUrl: 'https://worker.example.com',
    orchestratorSharedSecret: 'fixture-orchestrator-secret', processorSharedSecret: 'fixture-processor-secret' }));
});

it('saves flags and secrets together, retains masked fields, and rolls back invalid setup changes', async () => {
  expect(await saveProcessingSettingsAction({}, form({ orchestratorBaseUrl: 'https://worker.example.com',
    orchestratorSharedSecret: 'fixture-orchestrator-secret', processorSharedSecret: 'fixture-processor-secret' }))).toEqual({ saved: true });
  const result = await saveProcessingSettingsAction({}, form({ separateWorkerEnabled: false, orchestratorBaseUrl: 'file:///bad' }));
  expect(result.error).toMatch(/http/);
  expect((await getProcessingSettings()).separateWorkerEnabled).toBe(true);
  expect((await getProcessingConnectionSettings()).orchestratorBaseUrl).toBe('https://worker.example.com');

  expect(await saveProcessingSettingsAction({}, form({ separateWorkerEnabled: false,
    orchestratorSharedSecret: '', processorSharedSecret: '' }))).toEqual({ saved: true });
  expect((await getProcessingSettings()).separateWorkerEnabled).toBe(false);
  expect(await getProcessingConnectionSettings()).toMatchObject({ orchestratorBaseUrl: 'https://worker.example.com',
    orchestratorSharedSecret: 'fixture-orchestrator-secret', processorSharedSecret: 'fixture-processor-secret' });
});

it('rejects settings changes outside configuration permission', async () => {
  mockAllowed = false;
  await expect(saveProcessingSettingsAction({}, form())).rejects.toThrow('Unauthorized');
  expect((await getProcessingSettings()).separateWorkerEnabled).toBe(true);
});

it('rejects a stale dialog instead of replacing another administrator’s changes', async () => {
  const expected = JSON.stringify(await getProcessingSettings());
  const first = form({ registrationEnabled: false }); first.set('expectedSettings', expected);
  expect(await saveProcessingSettingsAction({}, first)).toEqual({ saved: true });
  const stale = form({ videoProcessingEnabled: false }); stale.set('expectedSettings', expected);
  expect((await saveProcessingSettingsAction({}, stale)).error).toMatch(/another session/);
  const saved = await getProcessingSettings();
  expect(saved.registrationEnabled).toBe(false);
  expect(saved.videoProcessingEnabled).toBe(true);
});
