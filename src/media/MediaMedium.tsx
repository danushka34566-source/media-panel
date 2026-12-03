'use client';

import usePreviewSourceRecovery from './usePreviewSourceRecovery';

import {
  Media,
  altTextForMedia,
  doesMediaNeedBlurCompatibility,
  getMediaPosterUrl,
  getMediaPreviewUrl,
  getMediaAspectRatio,
  isVideoMedia,
} from '.';
import { MediaSetCategory } from '../category';
import ImageMedium from '@/components/image/ImageMedium';
import { clsx } from 'clsx/lite';
import { pathForMedia } from '@/app/path';
import { usePathname, useRouter } from 'next/navigation';
import { getFeedSortByFromPath } from './sort/path';
import { memo, useEffect, useRef, useState, type RefObject } from 'react';
import useVisibility from '@/utility/useVisibility';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import MediaColors from './color/MediaColors';
import useVideoPreviewLifecycle from './video-preview-lifecycle';
import useMediaPreload from './useMediaPreload';
import InlineVideoPreview from './InlineVideoPreview';
import { rememberMediaScrollPosition } from './useMediaScrollRestoration';
import { isGeneratedDrivePoster } from './media-poster-delivery';

const HOVER_PREFETCH_DELAY_MS = 120;

type VideoCardOptions = {
  enableVideoPreview?: boolean
  preloadVideoPreview?: boolean
  autoPreviewEnabled?: boolean
  smartPreviewSelected?: boolean
  mountPreviewOnlyWhenVisible?: boolean
  previewGroupId?: string
  sequencePreviewStartup?: boolean
  previewStartupPriority?: boolean
};

function VideoCard({
  photo, cardRef, eager, priority, hovered,
  enableVideoPreview = true,
  preloadVideoPreview = false,
  autoPreviewEnabled = true,
  smartPreviewSelected = false,
  mountPreviewOnlyWhenVisible = false,
  previewGroupId,
  sequencePreviewStartup = false,
  previewStartupPriority = false,
}: VideoCardOptions & {
  photo: Media
  cardRef: RefObject<HTMLAnchorElement | null>
  eager: boolean
  priority?: boolean
  hovered: boolean
}) {
  const [posterFailure, setPosterFailure] = useState<{
    mediaId: string
    directOnly?: boolean
  }>();
  const failureForPhoto = posterFailure?.mediaId === photo.id ? posterFailure : undefined;
  const hasPosterFailed = Boolean(failureForPhoto && !failureForPhoto.directOnly);
  const posterSrc = getMediaPosterUrl(photo);
  const generatedDrivePoster = isGeneratedDrivePoster(posterSrc);
  const preferDirectPoster = generatedDrivePoster && !failureForPhoto?.directOnly;
  const previewSrc = getMediaPreviewUrl(photo);
  const wantsVideoPreview = autoPreviewEnabled || hovered;
  const previewSource = usePreviewSourceRecovery(previewSrc, enableVideoPreview && wantsVideoPreview);
  const { src: playbackPreviewSrc, failed: hasVideoFailed } = previewSource;
  const shouldRequestPreview = enableVideoPreview && wantsVideoPreview &&
    Boolean(previewSrc) && !hasVideoFailed;
  const showSelectionFeedback = smartPreviewSelected && shouldRequestPreview;
  const {
    shouldMount, shouldPlay, isActive, isExiting, markPrepared,
  } = useVideoPreviewLifecycle({
    ref: cardRef,
    enabled: shouldRequestPreview,
    preloadEnabled: Boolean(enableVideoPreview && preloadVideoPreview &&
      !mountPreviewOnlyWhenVisible && previewSrc && !hasVideoFailed),
    mountOnlyWhenVisible: mountPreviewOnlyWhenVisible,
    activeGroupId: previewGroupId,
    sequenceStartup: sequencePreviewStartup,
    startupPriority: previewStartupPriority,
    preloadUrl: playbackPreviewSrc,
  });
  const aspectRatio = getMediaAspectRatio(photo);

  return <div className="relative w-full h-full overflow-hidden bg-dim" style={{ aspectRatio }}>
    {posterSrc && !hasPosterFailed
      ? <ImageMedium
        key={preferDirectPoster ? 'drive-poster' : 'optimized-poster'}
        src={posterSrc}
        unoptimized={preferDirectPoster}
        fallbackToUnoptimized={!generatedDrivePoster}
        revealBeforeHydration
        aspectRatio={aspectRatio}
        alt={altTextForMedia(photo)}
        blurDataURL={photo.blurData}
        className="absolute inset-0 w-full h-full"
        classNameImage="w-full h-full object-cover"
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        onError={() => {
          if (preferDirectPoster) {
            setPosterFailure({ mediaId: photo.id, directOnly: true });
          } else if (!photo.blurData) {
            setPosterFailure({ mediaId: photo.id });
          }
        }}
        showLoadingIndicator
      />
      : <div className="absolute inset-0 bg-dim" />}
    {(shouldMount || isExiting) && playbackPreviewSrc && !hasVideoFailed &&
      <InlineVideoPreview
        src={playbackPreviewSrc}
        active={isActive}
        play={shouldPlay}
        priority={previewStartupPriority}
        onPrepared={markPrepared}
        onError={previewSource.onFatalError}
        onPlaying={previewSource.onPlaying}
      />}
    <div
      data-media-preview-selected={showSelectionFeedback || undefined}
      className={clsx(
        'absolute inset-0 pointer-events-none',
        'transition-opacity duration-200',
        (showSelectionFeedback || isActive || isExiting) && !hasVideoFailed
          ? 'opacity-0 group-hover:opacity-20'
          : 'opacity-100',
        'bg-gradient-to-b from-black/30 via-black/10 to-black/40',
      )}
    />
  </div>;
}

function MediaMedium({
  photo,
  sortBy: sortByProp,
  query,
  selected,
  priority,
  prefetch,
  className,
  onVisible,
  debugColor,
  enableVideoPreview,
  initiallyLoadPreviewImage = false,
  deferOffscreenMedia = false,
  observeMediaPreload = true,
  preloadVideoPreview,
  autoPreviewEnabled,
  smartPreviewSelected,
  mountPreviewOnlyWhenVisible,
  previewGroupId,
  sequencePreviewStartup,
  previewStartupPriority,
  hoverPreviewEnabled = false,
  ...categories
}: {
  photo: Media
  sortBy?: import('./sort').SortBy
  query?: string
  selected?: boolean
  priority?: boolean
  prefetch?: boolean
  className?: string
  onVisible?: () => void
  debugColor?: boolean
  initiallyLoadPreviewImage?: boolean
  deferOffscreenMedia?: boolean
  observeMediaPreload?: boolean
  hoverPreviewEnabled?: boolean
} & VideoCardOptions & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const sortBy = sortByProp ?? getFeedSortByFromPath(pathname);
  const href = pathForMedia({ photo, sortBy, query, ...categories });
  const hoverPrefetchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hoverPrefetchTimer.current), [href]);
  const [isHovered, setIsHovered] = useState(false);
  const { shouldLoad: shouldLoadMediaImage, isInRange } = useMediaPreload({
    ref,
    enabled: observeMediaPreload,
    preloadAheadPx: 1350,
    releaseBehindPx: 450,
    deferInitialMeasurement: true,
  });
  // Deep grid cards retain their sized link and scroll anchor. Only nearby
  // cards and a small recently seen set hold image and video elements.
  const shouldRenderMedia = !deferOffscreenMedia || shouldLoadMediaImage ||
    smartPreviewSelected || isHovered;
  // Let native lazy loading prioritize in-viewport posters. Eagerly requesting
  // the whole observer margin makes the visible cards wait behind offscreen
  // storage redirects, especially on a quick mobile scroll.
  const eagerPreviewImage = Boolean(priority) || initiallyLoadPreviewImage ||
    Boolean(smartPreviewSelected) || isHovered;

  useVisibility({
    ref,
    onVisible,
  });

  return (
    <LinkWithStatus
      ref={ref}
      href={href}
      data-media-id={photo.id}
      aria-label={!shouldRenderMedia ? altTextForMedia(photo) : undefined}
      className={clsx(
        'group',
        !shouldRenderMedia && 'relative bg-dim',
        'active:brightness-75',
        selected && 'brightness-50',
        className,
      )}
      prefetch={prefetch}
      scroll={false}
      flickerThreshold={0}
      onNavigate={() => rememberMediaScrollPosition(
        photo.id, ref.current ?? undefined,
      )}
      onPointerEnter={event => {
        if (event.pointerType === 'mouse') {
          if (hoverPreviewEnabled) { setIsHovered(true); }
          // A scroll can move many cards under a stationary pointer. Reserve
          // speculative route requests for cards the pointer pauses over.
          clearTimeout(hoverPrefetchTimer.current);
          hoverPrefetchTimer.current = setTimeout(() => {
            router.prefetch(href);
          }, HOVER_PREFETCH_DELAY_MS);
        }
      }}
      onFocus={event => {
        if (event.currentTarget.matches(':focus-visible')) {
          router.prefetch(href);
        }
      }}
      onPointerLeave={() => {
        clearTimeout(hoverPrefetchTimer.current);
        if (isHovered) { setIsHovered(false); }
      }}
    >
      {({ isLoading }) => (shouldRenderMedia || isLoading) &&
        <div className="relative w-full h-full">
          {isLoading &&
            <div className={clsx(
              'absolute inset-0 flex items-center justify-center',
              'text-white',
              'animate-fade-in',
              'z-10',
              'pointer-events-none',
            )}>
              <Spinner size={20} color="text" />
            </div>}
          {debugColor && photo.colorData &&
            <div className={clsx(
              'absolute inset-2 z-10',
              'opacity-0 group-hover:opacity-100 transition-opacity',
            )}>
              <MediaColors
                className="justify-end"
                colorData={photo.colorData}
              />
            </div>}
          {shouldRenderMedia && (isVideoMedia(photo)
            ? <VideoCard
              photo={photo}
              cardRef={ref}
              eager={eagerPreviewImage}
              priority={priority || previewStartupPriority}
              hovered={hoverPreviewEnabled && isHovered}
              {...{
                enableVideoPreview, autoPreviewEnabled,
                preloadVideoPreview: preloadVideoPreview && (!deferOffscreenMedia || isInRange),
                smartPreviewSelected, mountPreviewOnlyWhenVisible, previewGroupId,
                sequencePreviewStartup, previewStartupPriority,
              }}
            />
            : <ImageMedium
                src={photo.url}
                aspectRatio={photo.aspectRatio}
                blurDataURL={photo.blurData}
                blurCompatibilityMode={doesMediaNeedBlurCompatibility(photo)}
                revealBeforeHydration
                className="flex object-cover w-full h-full"
                classNameImage="object-cover w-full h-full"
                alt={altTextForMedia(photo)}
                priority={priority}
                loading={eagerPreviewImage ? 'eager' : 'lazy'}
                fetchPriority={priority ? 'high' : 'auto'}
                showLoadingIndicator
              />)}
        </div>}
    </LinkWithStatus>
  );
}

// Infinite feeds append pages frequently. Media records and their scalar
// display options stay stable between those appends, so avoid rerunning every
// card's image/video lifecycle hooks whenever the parent grid grows.
export default memo(MediaMedium);
