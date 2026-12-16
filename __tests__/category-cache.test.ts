import { getCountsForCategoriesCached, getDataForCategoriesCached } from '@/category/cache';
import { getCountsForCategories, getDataForCategories } from '@/category/data';

jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
jest.mock('../src/media/cache', () => ({ KEY_MEDIA: 'media' }));
jest.mock('../src/category/data', () => ({
  getCountsForCategories: jest.fn(),
  getDataForCategories: jest.fn(),
}));

it('shares a cold category read between the grid and its category counts', async () => {
  const data: Awaited<ReturnType<typeof getDataForCategories>> = {
    recents: [], years: [], cameras: [], lenses: [], albums: [],
    tags: [{ tag: 'sample', count: 2, lastModified: new Date() }],
    films: [], focalLengths: [], extraGroups: [],
  };
  const read = jest.mocked(getDataForCategories).mockResolvedValue(data);
  const count = jest.mocked(getCountsForCategories);
  const [received] = await Promise.all([
    getDataForCategoriesCached(),
    getCountsForCategoriesCached(),
  ]);

  expect(received).toBe(data);
  expect(count).toHaveBeenCalledWith(data);
  expect(read).toHaveBeenCalledTimes(1);
  await getDataForCategoriesCached();
  expect(read).toHaveBeenCalledTimes(2);
});
