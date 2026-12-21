/** @jest-environment node */
import { managedPanelOrigin, workerAdministrator } from './security';
let mockSession: unknown;
jest.mock('@/auth/server', () => ({ auth: async () => mockSession }));
let mockSettings: Record<string, string>;
jest.mock('@/configuration/runtime', () => ({ runtimeConfiguration: async () => mockSettings }));
beforeEach(() => {
  mockSettings = { NEXT_PUBLIC_DOMAIN: 'https://panel.example.test' };
  mockSession = { user: { id: 'fixture-admin', status: 'active', role: 'admin' } };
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
it('normalizes the existing saved Panel URL and rejects unsafe origins', async () => {
  mockSettings.NEXT_PUBLIC_DOMAIN = 'panel.example.test'; expect(await managedPanelOrigin()).toBe('https://panel.example.test');
  for (const invalid of ['https://user:password@panel.example.test', 'https://panel.example.test/path', 'http://panel.example.test']) {
    mockSettings.NEXT_PUBLIC_DOMAIN = invalid; await expect(managedPanelOrigin()).rejects.toThrow();
  }
});
