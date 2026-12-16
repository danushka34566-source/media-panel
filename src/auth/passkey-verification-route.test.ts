/** @jest-environment node */
import { POST } from '../../app/api/v1/auth/passkeys/authentication/verification/route';

const mockAuth = jest.fn();const mockSignIn = jest.fn();const mockUser = jest.fn();
const mockInput = jest.fn();const mockIdentity = jest.fn();
const mockPending = jest.fn(); const mockComplete = jest.fn();
jest.mock('./server', () => ({ auth: () => mockAuth(), signInWithVerifiedPasskey: (...args: unknown[]) => mockSignIn(...args) }));
jest.mock('./users', () => ({ findUserByIdentifier: (...args: unknown[]) => mockUser(...args),
  findUserById: (...args: unknown[]) => mockPending(...args),
  completeLoginVerificationChallenge: (...args: unknown[]) => mockComplete(...args),
}));
jest.mock('./passkeys', () => ({
  finishPasskeyAuthentication: () => mockIdentity(),
  PasskeyError: class extends Error { constructor(public status: number, message: string) { super(message); } },
}));
jest.mock('./passkey-http', () => ({
  passkeyResponseShape: {}, passkeyJson: () => mockInput(), passkeyBinding: async () => 'browser-binding',
  passkeyReply: (data: unknown) => Response.json(data),
  passkeyRoute: async (_request: Request, handler: (rp: unknown) => Promise<Response>) => {
    try { return await handler({}); } catch (error) { return Response.json({ error: (error as Error).message }, { status: (error as {status:number}).status }); }
  },
}));

beforeEach(() => {
  jest.resetAllMocks();mockInput.mockResolvedValue({ challengeId: 'fixture', response: {} });
  mockIdentity.mockResolvedValue({ userId: 'account-one', passkeyId: 'key-one' });mockAuth.mockResolvedValue(null);
  mockPending.mockResolvedValue({ id: 'account-one', loginVerificationNonce: 'current-nonce' });
  mockComplete.mockResolvedValue(true);
});
const verify = () => POST(new Request('https://panel.example/api/v1/auth/passkeys/authentication/verification', { method: 'POST' }));

it('completes an anonymous passkey sign-in', async () => {
  expect((await verify()).status).toBe(200);expect(mockSignIn).toHaveBeenCalledWith('account-one','key-one');
});
it('accepts the existing Google/email verification-pending account', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'account-one', status: 'active', twoFactorPending: true } });
  expect((await verify()).status).toBe(200);expect(mockSignIn).toHaveBeenCalledTimes(1);
  expect(mockComplete).toHaveBeenCalledWith('account-one', 'current-nonce');
});
it('rejects an expired verification challenge before completing sign-in', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'account-one', status: 'active', twoFactorPending: true } });
  mockComplete.mockResolvedValue(false);
  expect((await verify()).status).toBe(403);
  expect(mockSignIn).not.toHaveBeenCalled();
});
it('rejects a different passkey account during a pending verification', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'account-two', status: 'active', twoFactorPending: true } });
  expect((await verify()).status).toBe(409);expect(mockSignIn).not.toHaveBeenCalled();
});
it.each(['sam','sam@example.test'])('accepts a matching password/email verification identifier %s', async identifier => {
  mockInput.mockResolvedValue({ challengeId: 'fixture', response: {}, identifier });mockUser.mockResolvedValue({ id: 'account-one' });
  expect((await verify()).status).toBe(200);expect(mockUser).toHaveBeenCalledWith(identifier);
});
it.each([null,{ id: 'account-two' }])('rejects an unknown or different password/email account %j', async user => {
  mockInput.mockResolvedValue({ challengeId: 'fixture', response: {}, identifier: 'sam' });mockUser.mockResolvedValue(user);
  expect((await verify()).status).toBe(409);expect(mockSignIn).not.toHaveBeenCalled();
});
