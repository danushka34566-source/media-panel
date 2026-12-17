import { safelyQuery } from '@/db/query';
import { migrationForError } from '@/db/migration';
import { createMediaTable } from '@/media/query';
import { createAlbumsTable, createAlbumMediaTable } from '@/album/query';
jest.mock('@/db/migration', () => ({ migrationForError: jest.fn() }));
jest.mock('@/media/query', () => ({ createMediaTable: jest.fn(async () => undefined) }));
jest.mock('@/album/query', () => ({ createAlbumsTable: jest.fn(async () => undefined), createAlbumMediaTable: jest.fn(async () => undefined) }));
jest.mock('@/app/config', () => ({ ADMIN_SQL_DEBUG_ENABLED: false }));
beforeEach(() => jest.clearAllMocks());
it('returns a successful migration retry instead of rethrowing the resolved error', async () => {
  const original = new Error('column custom_groups does not exist');
  const run = jest.fn(async () => undefined);
  jest.mocked(migrationForError).mockReturnValue({ label: 'Groups', fields: [], run } as unknown as NonNullable<ReturnType<typeof migrationForError>>);
  const read = jest.fn().mockRejectedValueOnce(original).mockResolvedValueOnce({ count: 3 });
  await expect(safelyQuery(read, 'fixture')).resolves.toEqual({ count: 3 });
  expect(run).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(2);
  expect(createMediaTable).not.toHaveBeenCalled();
});
it('deduplicates concurrent fresh-schema creation and returns each recovered query', async () => {
  const original = new Error('relation "media" does not exist');
  jest.mocked(migrationForError).mockReturnValue(undefined);
  const first = jest.fn().mockRejectedValueOnce(original).mockResolvedValueOnce(['first']);
  const second = jest.fn().mockRejectedValueOnce(original).mockResolvedValueOnce(['second']);
  await expect(Promise.all([safelyQuery(first, 'first'), safelyQuery(second, 'second')])).resolves.toEqual([['first'], ['second']]);
  expect(createMediaTable).toHaveBeenCalledTimes(1);
  expect(createAlbumsTable).toHaveBeenCalledTimes(1);
  expect(createAlbumMediaTable).toHaveBeenCalledTimes(1);
});
