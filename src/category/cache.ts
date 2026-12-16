import { unstable_cache } from 'next/cache';
import { getCountsForCategories, getDataForCategories } from './data';
import { KEY_MEDIA } from '@/media/cache';

let categoryDataRequest: ReturnType<typeof getDataForCategories> | undefined;

export const getDataForCategoriesCached = unstable_cache(
  () => {
    // The grid, search, and category counts can request the same aggregates
    // before the persistent cache has been filled.
    categoryDataRequest ??= getDataForCategories().finally(() => {
      categoryDataRequest = undefined;
    });
    return categoryDataRequest;
  },
  [KEY_MEDIA, 'category-data'],
  { tags: [KEY_MEDIA], revalidate: 60 },
);

export const getCountsForCategoriesCached = async () =>
  getCountsForCategories(await getDataForCategoriesCached());
