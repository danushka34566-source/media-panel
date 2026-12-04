import MediaCategoryPage from '../app/category/[category]/[photoId]/page';
import { getMediaMetaCached } from '@/media/cache';
import { getStringEntityMediaNearIdCached } from '@/media/stringEntityPage';
import type { Media } from '@/media';

jest.mock('next/navigation', () => ({
  redirect: (path: string) => { throw new Error(`Redirected to ${path}`); },
}));
jest.mock('../src/app/path', () => ({ PATH_ROOT: '/' }));
jest.mock('../src/media', () => ({}));
jest.mock('../src/media/cache', () => ({ getMediaMetaCached: jest.fn() }));
jest.mock('../src/media/stringEntityPage', () => ({
  getStringEntityMediaNearIdCached: jest.fn(),
  getStringEntityPath: jest.fn(),
}));
jest.mock('../src/media/MediaDetailPage', () => () => null);
jest.mock('../src/media/MediaStringEntity', () => ({ MediaStringEntityHeader: () => null }));

const loadNearby = jest.mocked(getStringEntityMediaNearIdCached);
const loadMetadata = jest.mocked(getMediaMetaCached);
const openCategory = () => MediaCategoryPage({
  params: Promise.resolve({ photoId: 'selected', category: 'rock%20music' }),
});
const unknownMedia = { photo: undefined, photos: [], photosGrid: [], indexNumber: undefined };
const photo = { id: 'selected' } as Media;
const validMedia = { ...unknownMedia, photo, photos: [photo], indexNumber: 2 };

beforeEach(() => jest.resetAllMocks());

it('starts the collection metadata read before the related media finishes', async () => {
  let finishNearby!: (value: typeof validMedia) => void;
  loadNearby.mockReturnValueOnce(new Promise(resolve => { finishNearby = resolve; }));
  loadMetadata.mockResolvedValueOnce({ count: 80, dateRange: undefined });

  const page = openCategory();
  await Promise.resolve();
  expect(loadNearby).toHaveBeenCalledWith('selected', 'category', 'rock music');
  expect(loadMetadata).toHaveBeenCalledWith({ category: 'rock music' });
  finishNearby(validMedia);

  await expect(page).resolves.toMatchObject({ props: { photo, count: 80, indexNumber: 2 } });
});

it('redirects missing media even when the overlapping metadata read fails', async () => {
  loadNearby.mockResolvedValueOnce(unknownMedia);
  loadMetadata.mockRejectedValueOnce(new Error('Metadata unavailable'));

  await expect(openCategory()).rejects.toThrow('Redirected to /');
});

it('reports the metadata error when the requested media exists', async () => {
  loadNearby.mockResolvedValueOnce(validMedia);
  loadMetadata.mockRejectedValueOnce(new Error('Metadata unavailable'));

  await expect(openCategory()).rejects.toThrow('Metadata unavailable');
});
