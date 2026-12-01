'use client';

import { Media } from '.';
import { MediaSetCategory } from '../category';
import MediaMedium from './MediaMedium';
import { clsx } from 'clsx/lite';
import AnimateItems from '@/components/AnimateItems';
import { GRID_ASPECT_RATIO } from '@/app/config';
import { useAppState } from '@/app/AppState';
import SelectTileOverlay from '@/components/SelectTileOverlay';
import { Fragment, ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { GRID_GAP_CLASSNAME } from '@/components';
import { useSelectMediaState } from '@/admin/select/SelectMediaState';
import { DATA_KEY_MEDIA_GRID } from '@/admin/select/SelectMediaProvider';
import {
  getSmartPreviewIds,
  shouldAutoplayGridPreview,
  shouldPreloadGridPreview,
  shouldSuspendDetailSmartPreviews,
} from './smart-preview-rows';
import {
  DETAIL_MAIN_VIDEO_PLAYBACK_EVENT,
  type DetailMainVideoPlayback,
} from './detail-video-playback';
import PersonalFavoriteButton from './PersonalFavoriteButton';
import type { SortBy } from './sort';
import { MEDIA_ENTRANCE_STAGGER_DELAY } from './media-entrance-animation';

const WIDE_GRID_ASPECT_RATIO = 16 / 9;
const INITIAL_GRID_IMAGE_COUNT = 8;
const INITIAL_FEED_IMAGE_COUNT = 12;
const SMART_PREVIEW_ACTIVATION_EVENT = 'media-grid-smart-preview-activation';
const TOUCH_SCROLL_IDLE_MS = 300;

type PreviewPointer = { x: number, y: number, touchUntil?: number };

const findPreviewCardAtPoint = (x: number, y: number) => {
  const hit = (left: number, top: number) => document.elementFromPoint(left, top)
    ?.closest<HTMLElement>('[data-preview-id]');
  return hit(x, y) ?? hit(x, y + 12) ?? hit(x, y - 12) ??
    hit(x + 12, y) ?? hit(x - 12, y);
};

type SmartPreviewActivationDetail = {
  activeIds: string[]
}

const getDocumentLayoutTop = (card: HTMLElement) => {
  let element = card.parentElement;
  let top = 0;
  while (element) {
    top += element.offsetTop;
    element = element.offsetParent as HTMLElement | null;
  }
  return top;
};

const getNearbyRowCards = (card: HTMLElement, includeAdjacentRows: boolean) => {
  const wrapper = card.parentElement;
  const cards = [card];
  if (!wrapper) { return cards; }
  const activeTop = getDocumentLayoutTop(card);
  for (const direction of ['previousElementSibling', 'nextElementSibling'] as const) {
    let adjacentTop: number | undefined;
    for (let sibling = wrapper[direction]; sibling; sibling = sibling[direction]) {
      const item = sibling.firstElementChild;
      if (!(item instanceof HTMLElement) || !item.dataset.previewId) { break; }
      const top = getDocumentLayoutTop(item);
      if (top !== activeTop) {
        if (!includeAdjacentRows) { break; }
        adjacentTop ??= top;
        if (top !== adjacentTop) { break; }
      }
      cards.push(item);
    }
  }
  return cards;
};

export default function MediaGrid({
  photos,
  selectedMedia,
  sortBy,
  query,
  prioritizeInitialMedia,
  className,
  classNameMedia,
  animate = true,
  canStart,
  additionalTile,
  small,
  selectable = true,
  autoplaySmartPreviews = false,
  suspendSmartPreviewsOnMainPlayback = false,
  mountPreviewsOnlyWhenVisible = false,
  prefetchInitialMediaLinks = true,
  sequenceVideoPreviewStartup = true,
  enableVideoPreviews = true,
  animateOnFirstLoadOnly,
  onLastMediaVisible,
  onAnimationComplete,
  ...categories
}: {
  photos: Media[]
  selectedMedia?: Media
  sortBy?: SortBy
  query?: string
  prioritizeInitialMedia?: boolean
  className?: string
  classNameMedia?: string
  animate?: boolean
  canStart?: boolean
  additionalTile?: ReactNode
  small?: boolean
  selectable?: boolean
  autoplaySmartPreviews?: boolean
  suspendSmartPreviewsOnMainPlayback?: boolean
  mountPreviewsOnlyWhenVisible?: boolean
  prefetchInitialMediaLinks?: boolean
  sequenceVideoPreviewStartup?: boolean
  enableVideoPreviews?: boolean
  animateOnFirstLoadOnly?: boolean
  onLastMediaVisible?: () => void
  onAnimationComplete?: () => void
} & MediaSetCategory) {
  const {
    isGridHighDensity,
    isWideGrid,
    videoPreviewMode = 'smart',
  } = useAppState();
  const [smartPreviewIds, setSmartPreviewIds] = useState<Set<string>>(new Set());
  const [isMainVideoPlaying, setIsMainVideoPlaying] = useState(false);
  const [focusedPreviewId, setFocusedPreviewId] = useState<string>();
  const previewGroupId = useId();
  const gridRef = useRef<HTMLDivElement>(null);
  const previewPointerRef = useRef<PreviewPointer | undefined>(undefined);
  const gridMediaIds = useMemo(() => new Set(photos.map(photo => photo.id)), [photos]);
  const smartActivationFrameRef = useRef<number | undefined>(undefined);
  const pendingSmartCardRef = useRef<{
    getCard: () => HTMLElement | null | undefined
    includeAdjacentRows: boolean
  } | undefined>(undefined);
  const activeSmartCardRef = useRef<{
    id: string
    includeAdjacentRows: boolean
  } | undefined>(undefined);
  useEffect(() => {
    if (!suspendSmartPreviewsOnMainPlayback) { return; }
    const syncMainVideoPlayback = (event: Event) => {
      const { playing } = (
        event as CustomEvent<DetailMainVideoPlayback>
      ).detail;
      setIsMainVideoPlaying(playing);
    };
    window.addEventListener(
      DETAIL_MAIN_VIDEO_PLAYBACK_EVENT,
      syncMainVideoPlayback,
    );
    return () => window.removeEventListener(
      DETAIL_MAIN_VIDEO_PLAYBACK_EVENT,
      syncMainVideoPlayback,
    );
  }, [suspendSmartPreviewsOnMainPlayback]);
  const areSmartPreviewsSuspended = shouldSuspendDetailSmartPreviews(
    videoPreviewMode,
    suspendSmartPreviewsOnMainPlayback,
    isMainVideoPlaying,
  );
  useEffect(() => {
    const syncActivePreviews = (event: Event) => {
      const { activeIds } = (
        event as CustomEvent<SmartPreviewActivationDetail>
      ).detail;
      const nextIds = new Set(activeIds.filter(id => gridMediaIds.has(id)));
      setSmartPreviewIds(current => (
        current.size === nextIds.size &&
        [...current].every(id => nextIds.has(id))
      ) ? current : nextIds);
    };
    window.addEventListener(SMART_PREVIEW_ACTIVATION_EVENT, syncActivePreviews);
    return () => window.removeEventListener(
      SMART_PREVIEW_ACTIVATION_EVENT,
      syncActivePreviews,
    );
  }, [gridMediaIds]);
  const queueSmartRows = useCallback((
    getCard: () => HTMLElement | null | undefined,
    includeAdjacentRows: boolean,
  ) => {
    pendingSmartCardRef.current = { getCard, includeAdjacentRows };
    if (smartActivationFrameRef.current !== undefined) { return; }
    smartActivationFrameRef.current = requestAnimationFrame(() => {
      smartActivationFrameRef.current = undefined;
      const pending = pendingSmartCardRef.current;
      pendingSmartCardRef.current = undefined;
      const grid = gridRef.current;
      const activeCard = pending?.getCard();
      if (!pending || !grid || !activeCard || !grid.contains(activeCard)) { return; }
      const { includeAdjacentRows } = pending;
      const activeId = activeCard.dataset.previewId;
      const current = activeSmartCardRef.current;
      if (!activeId ||
        (current?.id === activeId && current.includeAdjacentRows === includeAdjacentRows)) {
        return;
      }
      activeSmartCardRef.current = { id: activeId, includeAdjacentRows };
      setFocusedPreviewId(activeId);
      // Fixed aspect ratio tiles fill the grid in DOM order. Measure the
      // target row and its neighbors without walking the accumulated feed.
      const cards = isWideGrid || GRID_ASPECT_RATIO !== 0
        ? getNearbyRowCards(activeCard, includeAdjacentRows)
        : Array.from(grid.querySelectorAll<HTMLElement>(
          '[data-media-smart-preview-card]',
        ));
      // Framer Motion transforms each wrapper during entrance animations, so
      // viewport coordinates can temporarily split one visual row. offsetTop
      // on the direct grid child is stable because transforms do not affect
      // layout. Scope the scan to this grid to avoid remeasuring every loaded
      // infinite-scroll page on each touch move.
      const activeIds = [...getSmartPreviewIds(cards.flatMap(item => {
        const id = item.dataset.previewId;
        return id ? [{ id, layoutTop: getDocumentLayoutTop(item) }] : [];
      }), activeId, includeAdjacentRows)];
      window.dispatchEvent(new CustomEvent<SmartPreviewActivationDetail>(
        SMART_PREVIEW_ACTIVATION_EVENT,
        { detail: { activeIds } },
      ));
    });
  }, [isWideGrid]);

  const {
    isSelectingMedia,
    selectedMediaIds,
    setSelectedMediaIds,
  } = useSelectMediaState();
  const followsSmartInput = !isSelectingMedia && enableVideoPreviews &&
    videoPreviewMode === 'smart' && !autoplaySmartPreviews;

  const cancelQueuedSmartRows = useCallback(() => {
    previewPointerRef.current = undefined;
    activeSmartCardRef.current = undefined;
    pendingSmartCardRef.current = undefined;
    if (smartActivationFrameRef.current !== undefined) {
      cancelAnimationFrame(smartActivationFrameRef.current);
      smartActivationFrameRef.current = undefined;
    }
  }, []);

  useEffect(() => {
    if (!followsSmartInput) { return; }
    const onScroll = (event: Event) => {
      const pointer = previewPointerRef.current;
      const grid = gridRef.current;
      if (!pointer || !grid || (event.target instanceof Element &&
        !event.target.contains(grid))) { return; }
      const touch = pointer.touchUntil !== undefined;
      if (pointer.touchUntil !== undefined) {
        const now = performance.now();
        if (now > pointer.touchUntil) {
          previewPointerRef.current = undefined;
          return;
        }
        pointer.touchUntil = now + TOUCH_SCROLL_IDLE_MS;
      }
      // A browser can cancel pointer moves while scrolling. During a touch
      // fling, follow the visible row in the swipe's column until it settles.
      queueSmartRows(() => touch
        ? findPreviewCardAtPoint(pointer.x, window.innerHeight / 2)
        : document.elementFromPoint(pointer.x, pointer.y)
          ?.closest<HTMLElement>('[data-preview-id]'), touch);
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      cancelQueuedSmartRows();
    };
  }, [cancelQueuedSmartRows, followsSmartInput, queueSmartRows]);

  const trackTouch = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!followsSmartInput || event.touches.length !== 1) { return; }
    const { clientX: x, clientY: y } = event.touches[0];
    previewPointerRef.current = { x, y, touchUntil: performance.now() + TOUCH_SCROLL_IDLE_MS };
    queueSmartRows(() => findPreviewCardAtPoint(x, y), true);
  };
  const finishTouch = () => {
    const pointer = previewPointerRef.current;
    if (pointer?.touchUntil !== undefined) {
      pointer.touchUntil = performance.now() + TOUCH_SCROLL_IDLE_MS;
    }
  };
  const trackMouse = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!followsSmartInput || event.pointerType !== 'mouse') { return; }
    previewPointerRef.current = { x: event.clientX, y: event.clientY };
    const target = event.target;
    queueSmartRows(() => (target as Element).closest<HTMLElement>('[data-preview-id]') ?? undefined, false);
  };
  return (
    <div
      ref={gridRef}
      onTouchStart={trackTouch}
      onTouchMove={trackTouch}
      onTouchEnd={finishTouch}
      onTouchCancel={finishTouch}
      {...{ [DATA_KEY_MEDIA_GRID]: selectable, className }}
    >
      <AnimateItems
        // Preserve the actual card/image/video nodes while grid contents grow.
        // The mode switch animates only visible surfaces, outside Framer's
        // all-item projection, so long feeds remain cheap to scroll.
        onPointerDown={event => {
          if (isSelectingMedia) { return; }
          const card = (event.target as HTMLElement | null)
            ?.closest<HTMLElement>('[data-preview-id]');
          if (card?.dataset.previewId) {
            setFocusedPreviewId(card.dataset.previewId);
          }
          trackMouse(event);
        }}
        onPointerMove={trackMouse}
        onPointerOver={trackMouse}
        onPointerLeave={event => {
          if (event.pointerType === 'mouse') {
            setFocusedPreviewId(undefined);
            cancelQueuedSmartRows();
            window.dispatchEvent(new CustomEvent<SmartPreviewActivationDetail>(
              SMART_PREVIEW_ACTIVATION_EVENT,
              { detail: { activeIds: [] } },
            ));
          }
        }}
        className={clsx(
          'grid grid-flow-row-dense',
          GRID_GAP_CLASSNAME,
          small
            ? 'grid-cols-3 xs:grid-cols-6'
            : isWideGrid
              ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'
              : isGridHighDensity
                ? 'grid-cols-2 xs:grid-cols-4 lg:grid-cols-6'
                : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-3 lg:grid-cols-4',
          'items-center',
        )}
        type={animate === false ? 'none' : undefined}
        fade={false}
        canStart={canStart}
        duration={0.7}
        staggerDelay={MEDIA_ENTRANCE_STAGGER_DELAY}
        distanceOffset={0}
        removeTransformAfterAnimation
        animateOnFirstLoadOnly={animateOnFirstLoadOnly}
        staggerOnFirstLoadOnly={false}
        onAnimationComplete={onAnimationComplete}
        items={photos.map((photo, index) => {
          const isSelected = selectedMediaIds?.includes(photo.id) ?? false;
          return <div
            key={photo.id}
            data-preview-id={photo.id}
            data-media-smart-preview-card
            className={clsx(
              'flex relative overflow-hidden',
              'group',
            )}
            style={{
              ...(
                (isWideGrid ? WIDE_GRID_ASPECT_RATIO : GRID_ASPECT_RATIO) !== 0
              ) && {
                aspectRatio: isWideGrid
                  ? WIDE_GRID_ASPECT_RATIO
                  : GRID_ASPECT_RATIO,
                },
            }}
          >
            <MediaMedium
              className={clsx(
                'flex w-full h-full',
                // Prevent photo navigation when selecting
                isSelectingMedia && 'pointer-events-none',
                classNameMedia,
              )}
              {...{
                photo,
                sortBy,
                query,
                ...categories,
                enableVideoPreview: enableVideoPreviews,
                // Limit route prefetching to the first viewport. Prefetching
                // every detail route in a large grid saturates the connection.
                prefetch: prefetchInitialMediaLinks && index < 6,
                selected: photo.id === selectedMedia?.id,
                // The detail hero owns the browser's high-priority image
                // slot. Related cards still mount immediately, but their
                // requests stay normal priority so they cannot delay the
                // hero poster or the first frame during navigation.
                priority: undefined,
                initiallyLoadPreviewImage:
                  index < (prioritizeInitialMedia
                    ? INITIAL_FEED_IMAGE_COUNT
                    : INITIAL_GRID_IMAGE_COUNT),
                preloadVideoPreview: !areSmartPreviewsSuspended &&
                  !mountPreviewsOnlyWhenVisible &&
                  shouldPreloadGridPreview(videoPreviewMode),
                onVisible: index === Math.max(0, photos.length - 48)
                  ? onLastMediaVisible
                  : undefined,
                autoPreviewEnabled: !areSmartPreviewsSuspended &&
                  shouldAutoplayGridPreview(
                    videoPreviewMode,
                    autoplaySmartPreviews,
                    smartPreviewIds.has(photo.id),
                  ),
                smartPreviewSelected: followsSmartInput && smartPreviewIds.has(photo.id),
                mountPreviewOnlyWhenVisible: mountPreviewsOnlyWhenVisible,
                previewGroupId,
                sequencePreviewStartup: sequenceVideoPreviewStartup,
                previewStartupPriority: focusedPreviewId === photo.id,
                // Smart mode uses the hovered row on desktop and three rows
                // on touch. The targeted video gets first startup priority.
                hoverPreviewEnabled: videoPreviewMode === 'off',
              }}
            />
            {!isSelectingMedia &&
              <PersonalFavoriteButton
                mediaId={photo.id}
                readOnly
                className="pointer-events-none right-2 top-2"
              />}
            {isSelectingMedia &&
              <SelectTileOverlay
                isSelected={isSelected}
                onSelectChange={() => setSelectedMediaIds?.(isSelected
                  ? (selectedMediaIds ?? []).filter(id => id !== photo.id)
                  : (selectedMediaIds ?? []).concat(photo.id),
                )}
              />}
          </div>;
        }).concat(additionalTile
          ? <Fragment key="more">{additionalTile}</Fragment>
          : [])}
        itemKeys={photos.map(photo => photo.id)
          .concat(additionalTile ? ['more'] : [])}
      />
    </div>
  );
};
