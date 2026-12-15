import 'server-only';

import { getDataForCategoriesCached } from '@/category/cache';
import { getDataForCategories } from '@/category/data';
import { getAppText } from '@/i18n/state/server';
import { photoQuantityText } from '@/media';
import { getMediaMetaCached } from '@/media/cache';
import {
  getUniqueCategories,
  getUniquePerformersWithMeta,
  getUniqueStudiosWithMeta,
  getUniqueVideoContentTypesWithMeta,
  getMediaMeta,
} from '@/media/query';

export const getCommandKData = async (fresh = false) => {
  const [
    count,
    categories,
    categoryItems,
    studioItems,
    performerItems,
    contentTypeItems,
  ] = await Promise.all([
    (fresh ? getMediaMeta() : getMediaMetaCached())
      .then(({ count }) => count)
      .catch(() => 0),
    fresh ? getDataForCategories() : getDataForCategoriesCached(),
    getUniqueCategories().catch(() => []),
    getUniqueStudiosWithMeta().catch(() => []),
    getUniquePerformersWithMeta().catch(() => []),
    getUniqueVideoContentTypesWithMeta().catch(() => []),
  ]);

  const appText = await getAppText();

  return {
    ...categories,
    categories: categoryItems,
    studios: studioItems,
    performers: performerItems,
    contentTypes: contentTypeItems,
    footer: photoQuantityText(count, appText, false),
  };
};

export type CommandKData = Awaited<ReturnType<typeof getCommandKData>>;
