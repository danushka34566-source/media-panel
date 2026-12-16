import { generateOgImageMetaForMedia } from '@/media';
import MediaEmptyState from '@/media/MediaEmptyState';
import { Metadata } from 'next/types';
import { cache } from 'react';
import MediaFullPage from '@/media/MediaFullPage';
import { getMediaPageCached } from '@/media/cache';
import type { SortBy, SortProps } from '@/media/sort';
import { getSortOptionsFromParams } from '@/media/sort/path';
import { getFeedQueryOptions } from '@/feed';
import { getShuffleFeedSeed } from '@/media/sort/shuffle-feed';

export const maxDuration = 60;

const getMediaPage = cache((sortBy: SortBy,  shuffleSeed?: string) =>
  getMediaPageCached(getFeedQueryOptions({ isGrid: false, sortBy,  shuffleSeed })));

export async function generateMetadata({
  params,
}: SortProps): Promise<Metadata> {
  const { sortBy } = await getSortOptionsFromParams(params);
  const { photos } = await getMediaPage(sortBy,  await getShuffleFeedSeed(sortBy))
    .catch(() => ({ photos: [], hasMore: false }));
  return generateOgImageMetaForMedia(photos);
}

export default async function FullPageSort({ params }: SortProps) {
  const sortOptions = await getSortOptionsFromParams(params);
  const shuffleSeed = await getShuffleFeedSeed(sortOptions.sortBy);
  const { photos, hasMore, shuffleAfterId } = await getMediaPage(
    sortOptions.sortBy,

    shuffleSeed,
  );

  return (
    photos.length > 0
      ? <MediaFullPage {...{
        photos,
        photosCount: hasMore ? photos.length + 1 : photos.length,
        initialHasMore: hasMore,
        initialShuffleAfterId: shuffleAfterId,
        ...sortOptions,
        shuffleSeed,
      }} />
      : <MediaEmptyState />
  );
}
