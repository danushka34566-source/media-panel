import { query } from '@/platforms/postgres';

const mockConnect = jest.fn();
const mockQuery = jest.fn();
const mockRelease = jest.fn();

jest.mock('pg', () => ({
  Pool: jest.fn(() => ({ connect: () => mockConnect(), on: jest.fn() })),
}));
jest.mock('../src/app/config', () => ({
  ACTIVE_POSTGRES_URL: 'postgresql://example.invalid:6543/db',
  POSTGRES_PROVIDER: 'supabase',
  POSTGRES_SSL_ENABLED: true,
}));

const authTimeout = Object.assign(new Error('(EAUTHTIMEOUT) timeout while waiting for message'), {
  code: '08006',
});
const client = { query: mockQuery, release: mockRelease };

beforeEach(() => {
  Reflect.deleteProperty(globalThis, '__mediaPanelPostgresSecurity');
  mockConnect.mockReset();
  mockQuery.mockReset();
  mockRelease.mockReset();
});

it('reconnects once after a pooler authentication timeout before submitting SQL', async () => {
  const result = { rows: [{ count: 1 }] };
  mockConnect.mockRejectedValueOnce(authTimeout).mockResolvedValue(client);
  mockQuery.mockResolvedValueOnce(undefined).mockResolvedValue(result);

  await expect(query('SELECT 1')).resolves.toBe(result);
  expect(mockConnect).toHaveBeenCalledTimes(3);
  expect(mockQuery).toHaveBeenNthCalledWith(2, 'SELECT 1', []);
  expect(mockRelease).toHaveBeenCalledTimes(2);
});

it('shares one security check between concurrent requests and skips it afterwards', async () => {
  mockConnect.mockResolvedValue(client);
  await Promise.all([query('SELECT 1'), query('SELECT 2')]);
  await query('SELECT 3');
  expect(mockQuery.mock.calls).toEqual([
    [expect.stringContaining('CREATE EVENT TRIGGER')],
    ['SELECT 1', []],
    ['SELECT 2', []],
    ['SELECT 3', []],
  ]);
});

it('surfaces a repeated pooler timeout without submitting SQL', async () => {
  mockConnect.mockRejectedValue(authTimeout);
  await expect(query('SELECT 1')).rejects.toBe(authTimeout);
  expect(mockConnect).toHaveBeenCalledTimes(2);
  expect(mockQuery).not.toHaveBeenCalled();
});

it('propagates credential and statement failures without reconnecting', async () => {
  const invalidCredentials = Object.assign(new Error('Invalid credentials'), { code: '28P01' });
  mockConnect.mockRejectedValueOnce(invalidCredentials);
  await expect(query('SELECT 1')).rejects.toBe(invalidCredentials);
  expect(mockConnect).toHaveBeenCalledTimes(1);

  mockConnect.mockResolvedValue(client);
  mockQuery.mockResolvedValueOnce(undefined).mockRejectedValueOnce(authTimeout);
  await expect(query('SELECT 1')).rejects.toBe(authTimeout);
  expect(mockConnect).toHaveBeenCalledTimes(3);
  expect(mockQuery).toHaveBeenCalledTimes(2);
  expect(mockRelease).toHaveBeenCalledTimes(2);
});

it('retries setup on the next request when installation fails', async () => {
  const timeout = Object.assign(new Error('lock timeout'), { code: '55P03' });
  mockConnect.mockResolvedValue(client);
  mockQuery.mockRejectedValueOnce(timeout);
  await expect(query('SELECT 1')).rejects.toBe(timeout);
  expect(mockQuery).toHaveBeenCalledTimes(1);

  await query('SELECT 2');
  expect(mockQuery.mock.calls).toEqual([
    [expect.stringContaining('CREATE EVENT TRIGGER')],
    [expect.stringContaining('CREATE EVENT TRIGGER')],
    ['SELECT 2', []],
  ]);
});
