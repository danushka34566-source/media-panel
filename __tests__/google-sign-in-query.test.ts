import { getGoogleSignInState, upsertGoogleUser } from '@/auth/users';

const mockQuery = jest.fn();
const mockTransactionQuery = jest.fn();
jest.mock('../src/platforms/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  withPostgresTransaction: (run: (client: unknown) => Promise<unknown>) =>
    run({ query: mockTransactionQuery }),
}));

const googleAccount = {
  googleSub: 'google-sub', email: ' Person@example.com ', name: 'Person',
};
const account = {
  id: 'account-id', email: 'person@example.com', google_sub: 'google-sub',
  status: 'active', email_verified: true,
};

beforeEach(() => {
  mockQuery.mockReset().mockResolvedValue({ rows: [] });
  mockTransactionQuery.mockReset().mockResolvedValueOnce({ rows: [] });
});

it('reads the setup and preferred Google identity using one query', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [{ installed: true, account }] });
  await expect(getGoogleSignInState(googleAccount.googleSub, googleAccount.email))
    .resolves.toEqual({ installed: true, account });
  expect(mockQuery).toHaveBeenCalledTimes(1);
  expect(mockQuery).toHaveBeenCalledWith(
    expect.stringContaining('ORDER BY (google_sub IS NOT DISTINCT FROM $1) DESC'),
    [googleAccount.googleSub, account.email],
  );
  expect(mockQuery.mock.calls[0][0]).not.toContain('password_hash');
});

it('checks the same identity under the setup lock before updating it', async () => {
  mockTransactionQuery.mockResolvedValueOnce({ rows: [{ installed: true, account }] })
    .mockResolvedValueOnce({ rows: [account] });
  await expect(upsertGoogleUser(googleAccount)).resolves.toMatchObject({ id: account.id });
  expect(mockTransactionQuery).toHaveBeenCalledTimes(3);
  expect(mockTransactionQuery.mock.calls[0][0]).toContain('LOCK TABLE');
  expect(mockTransactionQuery.mock.calls[1][0]).toContain('AS installed');
  expect(mockTransactionQuery.mock.calls[2][0]).toContain('UPDATE auth_users');
});

it('stops before updating a different Google identity on the same email', async () => {
  mockTransactionQuery.mockResolvedValueOnce({ rows: [{
    installed: true, account: { ...account, google_sub: 'different-sub' },
  }] });
  await expect(upsertGoogleUser(googleAccount))
    .rejects.toThrow('This email is already linked to a different Google account');
  expect(mockTransactionQuery).toHaveBeenCalledTimes(2);
});

it('rechecks the account that initiated linking before issuing any update', async () => {
  mockTransactionQuery.mockResolvedValueOnce({ rows: [{ installed: true, account }] });
  await expect(upsertGoogleUser({ ...googleAccount, expectedLinkUserId: 'other-id' }))
    .rejects.toThrow('This Google account does not match your profile email');
  expect(mockTransactionQuery).toHaveBeenCalledTimes(2);
});

it('keeps public Google registration disabled when there is no existing account', async () => {
  mockTransactionQuery.mockResolvedValueOnce({ rows: [{ installed: true, account: null }] });
  await expect(upsertGoogleUser({ ...googleAccount, allowNewUser: false }))
    .rejects.toThrow('New account registrations are disabled');
  expect(mockTransactionQuery).toHaveBeenCalledTimes(2);
});
