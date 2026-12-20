'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { GRID_PREVIEW_USER_GESTURE_EVENT } from './smart-preview-rows';

const PREVIEW_RETRY_COOLDOWN_MS = 15_000;
let retrySequence = 0;

function getFreshDrivePreviewUrl(src: string) {
  try {
    const url = new URL(src, window.location.origin);
    if (!/^https?:$/.test(url.protocol) || url.search ||
      !/\/storage\/[^/]+\/.+-preview\.[^.\/]+$/i.test(url.pathname)) {
      return src;
    }
    // Refresh Drive's cached redirect. Adding parameters to an already
    // signed object URL would invalidate the signature.
    url.searchParams.set('previewRetry', `${Date.now()}-${++retrySequence}`);
    return url.toString();
  } catch {
    return src;
  }
}

// Once the decoder exhausts its retries, release its slot. Allow one
// automatic restart after a cooldown or a fresh attempt on selection.
export default function usePreviewSourceRecovery(
  src: string | undefined,
  requested: boolean,
  ref?: RefObject<HTMLElement | null>,
) {
  const [selection, setSelection] = useState({ src, requested });
  const [failure, setFailure] = useState<{ automaticRetryUsed: boolean }>();
  const [retrySrc, setRetrySrc] = useState<string>();
  const automaticRetrySource = useRef<string | undefined>(undefined);

  if (selection.src !== src || selection.requested !== requested) {
    setSelection({ src, requested });
    if (selection.src !== src || requested) { setFailure(undefined); }
    if (selection.src !== src) { setRetrySrc(undefined); }
  }

  useEffect(() => {
    automaticRetrySource.current = undefined;
  }, [requested, src]);

  useEffect(() => {
    if (!src || !failure || !requested) { return; }
    let timer: number | undefined;
    const retry = (automatic: boolean) => {
      if (document.hidden) { return; }
      automaticRetrySource.current = automatic ? src : undefined;
      setRetrySrc(getFreshDrivePreviewUrl(src));
      setFailure(current => current === failure ? undefined : current);
    };
    const scheduleRetry = () => {
      window.clearTimeout(timer);
      if (!document.hidden && !failure.automaticRetryUsed) {
        timer = window.setTimeout(() => retry(true), PREVIEW_RETRY_COOLDOWN_MS);
      }
    };
    const onOnline = () => retry(false);
    // Full view requests eligible cards continuously. An observer is needed
    // only while a card has failed, so revisiting it can restart playback.
    const element = ref?.current;
    let wasOutsideViewport = false;
    const observer = element && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
        if (!entry?.isIntersecting) {
          wasOutsideViewport = true;
        } else if (wasOutsideViewport) {
          retry(false);
        }
      })
      : undefined;
    if (element) { observer?.observe(element); }
    // A failed card can remain selected after its bounded automatic retry.
    // A fresh touch/hover is a new request, even when requested stayed true.
    const onInteraction = () => retry(false);
    const onSelectionGesture = (event: Event) => {
      const id = element?.closest<HTMLElement>('[data-preview-id]')?.dataset.previewId;
      if (id && (event as CustomEvent<{ activeIds: string[] }>).detail.activeIds.includes(id)) {
        retry(false);
      }
    };
    element?.addEventListener('touchstart', onInteraction, { passive: true });
    element?.addEventListener('pointerenter', onInteraction);
    scheduleRetry();
    document.addEventListener('visibilitychange', scheduleRetry);
    window.addEventListener('online', onOnline);
    window.addEventListener(GRID_PREVIEW_USER_GESTURE_EVENT, onSelectionGesture);
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      element?.removeEventListener('touchstart', onInteraction);
      element?.removeEventListener('pointerenter', onInteraction);
      document.removeEventListener('visibilitychange', scheduleRetry);
      window.removeEventListener('online', onOnline);
      window.removeEventListener(GRID_PREVIEW_USER_GESTURE_EVENT, onSelectionGesture);
    };
  }, [failure, ref, requested, src]);

  return {
    src: retrySrc ?? src,
    failed: Boolean(failure),
    onFatalError: () => {
      if (src) {
        setFailure({
          automaticRetryUsed: automaticRetrySource.current === src,
        });
      }
    },
    onPlaying: () => { automaticRetrySource.current = undefined; },
  };
}
