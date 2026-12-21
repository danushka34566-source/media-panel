/** @jest-environment node */
import { managedPanelOrigin, workerAdministrator } from './security';
let mockSession: unknown;
jest.mock('@/auth/server', () => ({ auth: async () => mockSession }));
const saved = { panel: process.env.NILEFRAME_WORKER_PANEL_URL, auth: process.env.AUTH_URL,
  next: process.env.NEXTAUTH_URL, domain: process.env.NEXT_PUBLIC_DOMAIN };
beforeEach(() => {
  process.env.NILEFRAME_WORKER_PANEL_URL = 'https://panel.example.test';
  mockSession = { user: { id: 'fixture-admin', status: 'active', role: 'admin' } };
});
afterAll(() => {
  for (const [key, value] of Object.entries({ NILEFRAME_WORKER_PANEL_URL: saved.panel, AUTH_URL: saved.auth,
    NEXTAUTH_URL: saved.next, NEXT_PUBLIC_DOMAIN: saved.domain })) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
it('requires a verified panel administrator', async () => {
  expect(await workerAdministrator()).toBe('fixture-admin');
  for (const session of [null, { user: { id: 'fixture-user', status: 'active', role: 'user' } },
    { user: { id: 'fixture-admin', status: 'active', role: 'admin', twoFactorPending: true } }]) {
    mockSession = session; await expect(workerAdministrator()).rejects.toThrow('Administrator');
  }
});
it('rejects cross-origin mutations and accepts the configured public origin behind a reverse proxy', async () => {
  await expect(workerAdministrator(new Request('http://internal:3000/api/workers', { headers: { origin: 'https://attacker.example.test' } }), true)).rejects.toThrow('origin');
  await expect(workerAdministrator(new Request('http://internal:3000/api/workers', { headers: { origin: 'https://panel.example.test' } }), true)).resolves.toBe('fixture-admin');
});
it('normalizes configured domains and rejects unsafe origin configuration', () => {
  process.env.NILEFRAME_WORKER_PANEL_URL = 'panel.example.test'; expect(managedPanelOrigin()).toBe('https://panel.example.test');
  for (const invalid of ['https://user:password@panel.example.test', 'https://panel.example.test/path', 'http://panel.example.test']) {
    process.env.NILEFRAME_WORKER_PANEL_URL = invalid; expect(() => managedPanelOrigin()).toThrow();
  }
});
