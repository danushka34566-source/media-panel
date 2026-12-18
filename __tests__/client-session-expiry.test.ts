import type { Session } from 'next-auth';
import { createAuthStateFetcher } from '@/auth/client-session';
import { leaveExpiredWebSession } from '@/auth/web-session-document';

jest.mock('../src/auth/web-session-document', () => ({ leaveExpiredWebSession: jest.fn() }));
const web = { user: { id: 'user' }, sessionKind: 'web' } as Session;
const response = (data: unknown, required = false) => new Response(JSON.stringify(data), {
  headers: { 'X-Panel-Session-Required': required ? '1' : '0' },
});
beforeEach(() => { jest.clearAllMocks(); });
afterEach(() => { jest.restoreAllMocks(); });

it.each([false, true])('conceals the old web document before signed-out state reaches consumers (private=%s)', async required => {
  const events: string[] = [];
  jest.mocked(leaveExpiredWebSession).mockImplementation(() => { events.push('conceal'); });
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(response(null, required));
  const load = createAuthStateFetcher(web);
  await load().then(value => { expect(value).toBeNull(); events.push('publish-null'); });
  expect(events).toEqual(['conceal', 'publish-null']);
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
});
it('conceals protected HTML even when the first hydration check finds no session', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(response(null, true));
  await createAuthStateFetcher()();
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
});
it('preserves a valid login on a temporary backend failure', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 503 }))
    .mockResolvedValueOnce(response(null));
  const load = createAuthStateFetcher(web);
  await expect(load()).rejects.toThrow(); expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  await load(); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
});
it.each([undefined, { ...web, sessionKind: 'desktop' } as Session])('does not reload an ordinary public anonymous/native view', async initial => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(response(null));
  await createAuthStateFetcher(initial)();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled();
});
it('lets explicit sign-out own its existing navigation without a second public reload', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(response(null));
  const load = createAuthStateFetcher(web); load.reset(); await load();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled();
});
