'use client';

import { INFINITE_SCROLL_GRID_MULTIPLE, Media } from '.';
import InfiniteMediaScroll from './InfiniteMediaScroll';
import MediaGrid from './MediaGrid';
import { ComponentProps, useMemo } from 'react';
import { SortBy } from './sort';

const combineUniqueMedia = (initial: Media[], loaded: Media[]) => {
  const seenIds = new Set<string>();
  return [...initial, ...loaded].filter(photo => {
    if (seenIds.has(photo.id)) { return false; }
    seenIds.add(photo.id);
    return true;
  });
};

function InfiniteMediaGridResults({
  initialPhotos,
  photos,
  sortBy,
  query,
  canStart,
  onLastMediaVisible,
  ...categories
}: {
  initialPhotos: Media[]
  photos: Media[]
  sortBy?: SortBy
  query?: string
  canStart?: boolean
  onLastMediaVisible?: () => void
} & Omit<ComponentProps<typeof MediaGrid>, 'photos'>) {
  const combinedPhotos = useMemo(
    () => combineUniqueMedia(initialPhotos, photos),
    [initialPhotos, photos],
  );
  return <MediaGrid {...{
    photos: combinedPhotos,
    ...categories,
    sortBy,
    query,
    canStart,
    onLastMediaVisible,
  }} />;
}

export default function MediaGridInfinite({
  cacheKey,
  initialPhotos,
  initialOffset,
  sortBy,
  sortWithPriority,
  excludeFromFeeds,
  query,
  canStart,
  ...categories
}: {
  cacheKey: string
  initialPhotos?: Media[]
  initialOffset: number
  sortBy?: SortBy
  sortWithPriority?: boolean
  excludeFromFeeds?: boolean
  query?: string
} & Omit<ComponentProps<typeof MediaGrid>, 'photos'>) {
  return (
    <InfiniteMediaScroll
      cacheKey={cacheKey}
      // The server-rendered first page can be slightly older than the live
      // database while uploads are registering. Exclude those exact cards and
      // paginate the remaining result set from zero; offsetting the live set
      // by the stale first-page length otherwise overlaps one or two IDs, and
      // client dedupe leaves the appended bottom row short.
      initialOffset={initialPhotos?.length ? 0 : initialOffset}
      excludeIds={initialPhotos?.map(photo => photo.id)}
      itemsPerPage={INFINITE_SCROLL_GRID_MULTIPLE}
      coalescePages
      startImmediately
      sortBy={sortBy}
      sortWithPriority={sortWithPriority}
      excludeFromFeeds={excludeFromFeeds}
      query={query}
      // Mobile users can cross several rows in one swipe. Start the next
      // page early enough for the media query to finish before the current
      // batch ends. This only prefetches the metadata page; card images and
      // video decoders remain governed by their existing viewport queues.
      loadAheadViewports={4}
      restoreCachedPagesOnRemount
      {...categories}
    >
      {({ key, photos, onLastMediaVisible }) => <InfiniteMediaGridResults
        key={key}
        initialPhotos={initialPhotos ?? []}
        photos={photos}
        {...categories}
        sortBy={sortBy}
        query={query}
        canStart={canStart}
        onLastMediaVisible={onLastMediaVisible}
      />}
    </InfiniteMediaScroll>
  );
}
