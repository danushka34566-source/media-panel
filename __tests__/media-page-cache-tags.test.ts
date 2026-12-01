import { unstable_cache } from 'next/cache';
import { getMediaPageCached, KEY_MEDIA } from '@/media/cache';

jest.mock('next/cache', () => ({
  unstable_cache: jest.fn(read => read),
}));
jest.mock('../src/media/query', () => ({
  getMediaPage: async () => ({ photos: [], hasMore: true }),
}));
jest.mock('../src/media', () => ({
  parseCachedMediaItemsDates: (items: unknown[]) => items,
}));
jest.mock('../src/camera', () => ({}));
jest.mock('../src/lens', () => ({}));
jest.mock('../src/app/path', () => ({}));
jest.mock('../src/app/config', () => ({}));

it('keys pages by their exclusions without sending the ID list as a cache tag', async () => {
  const cache = jest.mocked(unstable_cache);
  cache.mockClear();
  const excludeIds = Array.from({ length: 48 }, (_, index) =>
    String(index).padStart(12, '0'));
  const query = 'x'.repeat(300);

  await getMediaPageCached({ limit: 36, excludeIds, query });
  await getMediaPageCached({ limit: 36, excludeIds: excludeIds.slice(1), query });

  const [, firstKey, options] = cache.mock.calls[0];
  expect(firstKey).toContain(`excludeIds-${excludeIds.join(',')}`);
  expect(firstKey).not.toEqual(cache.mock.calls[1][1]);
  expect(options?.tags).toContain(KEY_MEDIA);
  expect(options?.tags?.some(tag => tag.startsWith('excludeIds-'))).toBe(false);
  expect(options?.tags?.every(tag => tag.length <= 256)).toBe(true);
});
