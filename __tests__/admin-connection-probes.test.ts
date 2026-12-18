import { testConnectionsAction } from '@/admin/actions';
import { testDatabaseConnection } from '@/platforms/postgres';
import { testStorageConnection } from '@/platforms/storage';
jest.mock('next/cache', () => ({ unstable_cache: (read: () => unknown) => read }));
jest.mock('../src/auth/server', () => ({ runAuthenticatedAdminServerAction: async <T>(check: () => T) => check() }));
jest.mock('../src/app/config', () => ({ APP_CONFIGURATION: { hasDatabase: true, hasDriveStorage: true, currentStorage: 'drive' } }));
jest.mock('../src/platforms/postgres', () => ({ testDatabaseConnection: jest.fn() }));
jest.mock('../src/platforms/storage', () => ({ testStorageConnection: jest.fn() }));
jest.mock('../src/configuration/private-runtime', () => ({ storageAvailability: async () => ({ drive: true, r2: false }) }));
jest.mock('../src/media/query', () => ({}));
jest.mock('../src/media/cache', () => ({}));
jest.mock('../src/album/query', () => ({}));
jest.mock('../src/admin/insights', () => ({}));
it('keeps database and storage connection probes after external services are removed', async () => {
  jest.mocked(testDatabaseConnection).mockRejectedValueOnce(false);
  jest.mocked(testStorageConnection).mockRejectedValueOnce(new Error('Storage unavailable'));
  await expect(testConnectionsAction()).resolves.toEqual({ databaseError: 'Connection check failed.',
    driveStorageError: 'Storage unavailable', cloudflareR2StorageError: '' });
});
