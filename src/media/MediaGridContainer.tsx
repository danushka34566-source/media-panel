'use client';

import AppGrid from '@/components/AppGrid';
import MediaGrid from './MediaGrid';
import MediaGridInfinite from './MediaGridInfinite';
import { clsx } from 'clsx/lite';
import AnimateItems from '@/components/AnimateItems';
import {
  ComponentProps,
  Fragment,
  ReactNode,
  type RefObject,
  useRef,
} from 'react';
import { GRID_SPACE_CLASSNAME } from '@/components';
import { SortBy } from './sort';
import useMediaScrollRestoration from './useMediaScrollRestoration';
import { useGroupCatalog } from '@/groups/GroupProvider';

function MediaGridScrollRestoration({ cacheKey, feedComplete, query, feedRef, shuffleSeed }: {
  cacheKey: string
  feedComplete: boolean
  query?: string
  feedRef: RefObject<HTMLDivElement | null>
  shuffleSeed?: string
}) {
  useMediaScrollRestoration(cacheKey, false, feedComplete, query, feedRef, shuffleSeed);
  return null;
}

export default function MediaGridContainer({
  cacheKey,
  photos,
  count,
  initialHasMore,
  initialShuffleAfterId,
  sortBy,

  shuffleSeed,
  excludeFromFeeds,
  query,
  header,
  sidebar,
  className,
  ...categories
}: {
  cacheKey: string
  count: number
  initialHasMore?: boolean
  initialShuffleAfterId?: string
  sortBy?: SortBy

  excludeFromFeeds?: boolean
  query?: string
  header?: ReactNode
  sidebar?: ReactNode
  className?: string
} & ComponentProps<typeof MediaGrid>) {
  const hasMore = initialHasMore ?? count > photos.length;
  const feedRef = useRef<HTMLDivElement>(null);
  const { revision } = useGroupCatalog();
  const filtered = cacheKey === 'personal-favorites' ||
    ['recent', 'year', 'camera', 'lens', 'album', 'tag', 'category', 'studio', 'performer',
      'contentType', 'film', 'focal', 'group'].some(key => Boolean(categories[key as keyof typeof categories]));
  const resolvedCacheKey = filtered ? `${cacheKey}:groups:${revision}` : cacheKey;

  return (
    <AppGrid
      contentMain={<div className={clsx(
        header && 'space-y-8 mt-1.5',
        className,
      )}>
        {header &&
          <AnimateItems
            type="bottom"
            items={[<Fragment key="header">{header}</Fragment>]}
            animateOnFirstLoadOnly
          />}
        <div ref={feedRef} className={GRID_SPACE_CLASSNAME} data-shuffle-feed={shuffleSeed}>
          {hasMore
            ?
            <MediaGridInfinite key={`${resolvedCacheKey}:${shuffleSeed ?? sortBy ?? ''}`} {...{
              cacheKey: resolvedCacheKey,
              initialPhotos: photos,
              initialOffset: photos.length,
              initialShuffleAfterId,
              sortBy,

              shuffleSeed,
              excludeFromFeeds,
              query,
              ...categories,
              animate: categories.animate !== false,
            }} />
            : <MediaGrid {...{
              photos,
              prioritizeInitialPosters: true,
              shuffleSeed,
              sortBy,
              query,
              ...categories,
              navigationScope: `${resolvedCacheKey}:${shuffleSeed ?? sortBy ?? ''}`,
              animate: categories.animate !== false,
            }} />}
        </div>
        <MediaGridScrollRestoration
          cacheKey={resolvedCacheKey} feedComplete={!hasMore} query={query} feedRef={feedRef} shuffleSeed={shuffleSeed}
        />
      </div>}
      contentSide={sidebar}
    />
  );
}
