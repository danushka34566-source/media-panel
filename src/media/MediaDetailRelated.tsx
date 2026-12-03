'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import AppGrid from '@/components/AppGrid';
import { getDisplayTranscodeStatus, getMediaPreviewUrl, Media } from '.';
import MediaGrid from './MediaGrid';
import { MediaSetCategory } from '../category';
import type { SortBy } from './sort';
import useVisibility from '@/utility/useVisibility';
import {
  isDetailPreviewStartupComplete,
  subscribeDetailPreviewStartup,
} from './detail-preview-startup';

export default function MediaDetailRelated({
  photos,
  selectedMedia,
  sortBy,
  query,
  ...categories
}: {
  photos: Media[]
  selectedMedia?: Media
  sortBy?: SortBy
  query?: string
} & MediaSetCategory) {
  const waitsForMainPreview = Boolean(
    selectedMedia &&
    !getDisplayTranscodeStatus(selectedMedia) &&
    getMediaPreviewUrl(selectedMedia),
  );
  const isMainPreviewPrepared = useSyncExternalStore(
    onStoreChange => subscribeDetailPreviewStartup(onStoreChange),
    () => Boolean(
      selectedMedia &&
      isDetailPreviewStartupComplete(selectedMedia.id),
    ),
    () => false,
  );
  const relatedRef = useRef<HTMLDivElement>(null);
  const [isRelatedVisible, setIsRelatedVisible] = useState(false);
  useVisibility({
    ref: relatedRef,
    onVisible: () => setIsRelatedVisible(true),
    onHidden: () => setIsRelatedVisible(false),
  });
  const canStartRelatedPreviews = !waitsForMainPreview ||
    isMainPreviewPrepared || isRelatedVisible;

  return <AppGrid containerRef={relatedRef} contentMain={<MediaGrid
    photos={photos}
    selectedMedia={selectedMedia}
    sortBy={sortBy}
    query={query}
    {...categories}
    // Start the small, fixed related set as soon as its HTML streams.
    // The hero retains the high-priority network slot.
    prioritizeInitialMedia
    autoplaySmartPreviews
    suspendSmartPreviewsOnMainPlayback
    // Posters are mounted and prepared ahead of the viewport, while video
    // decoders are reserved for cards that are actually visible. This keeps
    // the main player responsive without delaying the related image grid.
    mountPreviewsOnlyWhenVisible
    prefetchInitialMediaLinks={false}
    sequenceVideoPreviewStartup
    enableVideoPreviews={canStartRelatedPreviews}
    animateOnFirstLoadOnly
  />} />;
}
