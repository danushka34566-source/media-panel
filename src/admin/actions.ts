'use server';

import { runAuthenticatedAdminServerAction } from '@/auth/server';
import { unstable_cache } from 'next/cache';


import { testDatabaseConnection } from '@/platforms/postgres';
import { testStorageConnection } from '@/platforms/storage';
import { storageAvailability } from '@/configuration/private-runtime';

import { APP_CONFIGURATION } from '@/app/config';
import {
  getUniqueCategories,
  getMediaTypeCounts,
  getUniqueTags,

} from '@/media/query';
import {
  getMediaMetaCached,
  getMediaInNeedOfUpdateCountCached,
} from '@/media/cache';
import {
  getGitHubMetaForCurrentApp,
  indicatorStatusForSignificantInsights,
} from './insights';
import { getAlbumsWithMeta } from '@/album/query';

const getAlbumsCountCached = unstable_cache(
  () => getAlbumsWithMeta()
    .then(albums => albums.length)
    .catch(() => 0),
  ['admin-albums-count'],
  { revalidate: 60 },
);

const getCategoriesCountCached = unstable_cache(
  () => getUniqueCategories()
    .then(categories => categories.length)
    .catch(() => 0),
  ['admin-categories-count'],
  { revalidate: 60 },
);

const getTagsCountCached = unstable_cache(
  () => getUniqueTags()
    .then(tags => tags.length)
    .catch(() => 0),
  ['admin-tags-count'],
  { revalidate: 60 },
);



export type AdminData = Awaited<ReturnType<typeof getAdminDataAction>>;

export const getAdminDataAction = async () =>
  runAuthenticatedAdminServerAction(async () => {
    const [
      photosCount,
      photosCountHidden,
      mediaCountNeedSync,
      codeMeta,
      albumsCount,
      categoriesCount,
      tagsCount,

      mediaTypeCounts,
    ] = await Promise.all([
      getMediaMetaCached()
        .then(({ count }) => count)
        .catch(() => 0),
      getMediaMetaCached({ hidden: 'only' })
        .then(({ count }) => count)
        .catch(() => 0),
      getMediaInNeedOfUpdateCountCached()
        .catch(() => 0),
      getGitHubMetaForCurrentApp(),
      getAlbumsCountCached(),
      getCategoriesCountCached(),
      getTagsCountCached(),
      getMediaTypeCounts({ hidden: 'include' })
        .catch(() => ({ photos: 0, videos: 0, total: 0 })),
    ]);

    const insightsIndicatorStatus = indicatorStatusForSignificantInsights({
      codeMeta,
      mediaCountNeedSync,
    });

    const photosCountTotal = (
      photosCount !== undefined &&
      photosCountHidden !== undefined
    )
      ? photosCount + photosCountHidden
      : undefined;

    return {
      photosCount,
      photosCountHidden,
      photosCountNeedSync: mediaCountNeedSync,
      photosCountTotal,
      mediaCounts: {
        photos: mediaTypeCounts.photos,
        videos: mediaTypeCounts.videos,
        total: mediaTypeCounts.total,
      },
      uploadsCount: 0,
      albumsCount,
      categoriesCount,
      tagsCount,

      insightsIndicatorStatus,
    } as const;
  });

const scanForError = async (
  shouldCheck: boolean,
  check: () => Promise<unknown>,
): Promise<string> => {
  if (!shouldCheck) { return ''; }
  try {
    await check();
    return '';
  } catch (error) {
    return (error instanceof Error && error.message.trim()) ||
      'Connection check failed.';
  }
};

export const testConnectionsAction = async () =>
  runAuthenticatedAdminServerAction(async () => {
    const {
      hasDatabase,
      currentStorage,



    } = APP_CONFIGURATION;
    const available = await storageAvailability();

    const [
      databaseError,
      driveStorageError,
      cloudflareR2StorageError,

    ] = await Promise.all([
      scanForError(hasDatabase, testDatabaseConnection),
      scanForError(
        currentStorage === 'drive' && available.drive,
        () => testStorageConnection('drive'),
      ),
      scanForError(
        currentStorage === 'cloudflare-r2' && available.r2,
        () => testStorageConnection('cloudflare-r2'),
      ),
    ]);

    return {
      databaseError,
      driveStorageError,
      cloudflareR2StorageError,

    };
  });
