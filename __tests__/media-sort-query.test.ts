import { getUserMediaSortBy } from '@/auth/users';

const mockQuery = jest.fn();
jest.mock('../src/platforms/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  withPostgresTransaction: jest.fn(),
}));

beforeEach(() => mockQuery.mockReset());

it('reads the stored sort without fetching the account or changing its schema', async () => {
  mockQuery.mockResolvedValue({ rows: [{ media_sort_by: 'createdAtAsc' }] });

  await expect(getUserMediaSortBy('account-id')).resolves.toBe('createdAtAsc');
  expect(mockQuery).toHaveBeenCalledTimes(1);
  expect(mockQuery).toHaveBeenCalledWith(
    expect.stringContaining('SELECT media_sort_by FROM auth_users'), ['account-id'],
  );
});

it('adds the preference through the existing setup path on an older schema', async () => {
  mockQuery.mockRejectedValueOnce({ code: '42703' })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ media_sort_by: null }] });

  await expect(getUserMediaSortBy('account-id')).resolves.toBeNull();
  expect(mockQuery).toHaveBeenCalledTimes(3);
  expect(mockQuery.mock.calls[1][0]).toContain('ADD COLUMN IF NOT EXISTS media_sort_by');
  expect(mockQuery.mock.calls[2]).toEqual(mockQuery.mock.calls[0]);
});
