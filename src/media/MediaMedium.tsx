'use client';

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
import { memo, useEffect, useRef, useState } from 'react';
import useVisibility from '@/utility/useVisibility';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import MediaColors from './color/MediaColors';
import useVideoPreviewLifecycle from './video-preview-lifecycle';
import useMediaPreload from './useMediaPreload';
import InlineVideoPreview from './InlineVideoPreview';
import { rememberMediaScrollPosition } from './useMediaScrollRestoration';

const HOVER_PREFETCH_DELAY_MS = 120;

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
  enableVideoPreview = true,
  initiallyLoadPreviewImage = false,
  preloadVideoPreview = false,
  autoPreviewEnabled = true,
  smartPreviewSelected = false,
  mountPreviewOnlyWhenVisible = false,
  previewGroupId,
  sequencePreviewStartup = false,
  previewStartupPriority = false,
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
  enableVideoPreview?: boolean
  initiallyLoadPreviewImage?: boolean
  preloadVideoPreview?: boolean
  autoPreviewEnabled?: boolean
  smartPreviewSelected?: boolean
  mountPreviewOnlyWhenVisible?: boolean
  previewGroupId?: string
  sequencePreviewStartup?: boolean
  previewStartupPriority?: boolean
  hoverPreviewEnabled?: boolean
} & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const sortBy = sortByProp ?? getFeedSortByFromPath(pathname);
  const href = pathForMedia({ photo, sortBy, query, ...categories });
  const hoverPrefetchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hoverPrefetchTimer.current), [href]);
  const [isHovered, setIsHovered] = useState(false);
  const [failedPreview, setFailedPreview] = useState<{
    src: string
    failedOnActivation: boolean
  }>();
  const [posterFailedMediaId, setPosterFailedMediaId] = useState<string>();
  const hasPosterFailed = posterFailedMediaId === photo.id;
  const posterSrc = getMediaPosterUrl(photo);
  const previewSrc = getMediaPreviewUrl(photo);
  const wantsVideoPreview = autoPreviewEnabled || (hoverPreviewEnabled && isHovered);
  // A browser can defer or reject offscreen decoding. Give the preview a
  // fresh attempt when the user targets it, even if warming exhausted retries.
  const hasVideoFailed = Boolean(failedPreview && failedPreview.src === previewSrc &&
    (!wantsVideoPreview || failedPreview.failedOnActivation));
  const shouldRequestPreview = enableVideoPreview && wantsVideoPreview &&
    Boolean(previewSrc) && !hasVideoFailed;
  const showSelectionFeedback = smartPreviewSelected && shouldRequestPreview;
  const {
    shouldMount: shouldMountPreview,
    shouldPlay: shouldPlayPreview,
    isActive: isPreviewActive,
    isExiting: isPreviewExiting,
    markPrepared,
  } = useVideoPreviewLifecycle({
    ref,
    enabled: isVideoMedia(photo) && shouldRequestPreview,
    preloadEnabled: Boolean(
      isVideoMedia(photo) &&
      enableVideoPreview &&
      preloadVideoPreview &&
      !mountPreviewOnlyWhenVisible &&
      previewSrc &&
      !hasVideoFailed,
    ),
    mountOnlyWhenVisible: mountPreviewOnlyWhenVisible,
    activeGroupId: previewGroupId,
    sequenceStartup: sequencePreviewStartup,
    startupPriority: previewStartupPriority,
    preloadUrl: previewSrc,
  });
  const shouldRenderPreview = shouldMountPreview || isPreviewExiting;
  const { shouldLoad: shouldLoadMediaImage } = useMediaPreload({
    ref,
    // The image element is mounted immediately; promote it out of native lazy
    // loading several rows before the card is reached. The bounded window
    // prevents a long grid from decoding every poster at once on mobile.
    preloadAheadPx: 2400,
    releaseBehindPx: 800,
    deferInitialMeasurement: true,
  });
  // Keep image/poster elements mounted from the first render. Native lazy
  // loading still bounds network work; once a card enters the preload range,
  // promote it to eager so returning upward is immediate as well.
  const eagerPreviewImage = Boolean(priority) ||
    initiallyLoadPreviewImage ||
    shouldLoadMediaImage;

  useVisibility({
    ref,
    onVisible,
  });

  return (
    <LinkWithStatus
      ref={ref}
      href={href}
      data-media-id={photo.id}
      className={clsx(
        'group',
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
          setIsHovered(true);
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
        setIsHovered(false);
      }}
    >
      {({ isLoading }) =>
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
          {isVideoMedia(photo)
            ? <div
              className={clsx(
                'relative w-full h-full overflow-hidden',
                'bg-dim',
              )}
              style={{ aspectRatio: getMediaAspectRatio(photo) }}
            >
              {posterSrc && !hasPosterFailed
                ? <ImageMedium
                  src={posterSrc}
                  // Use the optimized poster when available, then fall back
                  // to the stable Drive/R2 URL if the optimizer rejects it.
                  fallbackToUnoptimized
                  revealBeforeHydration
                  aspectRatio={getMediaAspectRatio(photo)}
                  alt={altTextForMedia(photo)}
                  blurDataURL={photo.blurData}
                  className="absolute inset-0 w-full h-full"
                  classNameImage="w-full h-full object-cover"
                  loading={eagerPreviewImage ? 'eager' : 'lazy'}
                  fetchPriority={priority ? 'high' : 'auto'}
                  onError={() => {
                    if (!photo.blurData) {
                      setPosterFailedMediaId(photo.id);
                    }
                  }}
                  showLoadingIndicator
                />
                : <div className="absolute inset-0 bg-dim" />}
              {shouldRenderPreview && previewSrc && !hasVideoFailed && (
                <InlineVideoPreview
                  src={previewSrc}
                  active={isPreviewActive}
                  play={shouldPlayPreview}
                  priority={previewStartupPriority}
                  onPrepared={markPrepared}
                  onError={() => setFailedPreview({
                    src: previewSrc,
                    failedOnActivation: wantsVideoPreview,
                  })}
                />
              )}
              <div
                data-media-preview-selected={showSelectionFeedback || undefined}
                className={clsx(
                  'absolute inset-0 pointer-events-none',
                  'transition-opacity duration-200',
                  (showSelectionFeedback || isPreviewActive || isPreviewExiting) &&
                    !hasVideoFailed
                    ? 'opacity-0 group-hover:opacity-20'
                    : 'opacity-100',
                  'bg-gradient-to-b from-black/30 via-black/10 to-black/40',
                )}
              />
            </div>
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
              />}
        </div>}
    </LinkWithStatus>
  );
}

// Infinite feeds append pages frequently. Media records and their scalar
// display options stay stable between those appends, so avoid rerunning every
// card's image/video lifecycle hooks whenever the parent grid grows.
export default memo(MediaMedium);
