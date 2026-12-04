'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

// Leave room for viewport requests on HTTP/1.1 storage and image origins.
const MAX_BACKGROUND_POSTERS = 4;
const BACKGROUND_BATCH_INTERVAL_MS = 250;
const BACKGROUND_SLOT_TIMEOUT_MS = 4_000;
const SCROLL_SAMPLE_WINDOW_MS = BACKGROUND_BATCH_INTERVAL_MS * 2;
export const GRID_POSTER_PRELOAD_AHEAD_PX = 1600;
export const GRID_POSTER_RELEASE_BEHIND_PX = 850;

type PosterRequest = {
  tile: HTMLElement
  start: () => void
  started: boolean
};

const queued = new Set<PosterRequest>();
const activeBackground = new Map<PosterRequest, number>();
let frame: number | undefined;
let nextBatchTimer: number | undefined;
let previousScrollSample: { top: number, time: number } | undefined;
let scrollDirection = 0;
let lastScrollTime = -Infinity;

const schedule = () => {
  if (document.hidden || frame !== undefined || nextBatchTimer !== undefined ||
    queued.size === 0 || activeBackground.size >= MAX_BACKGROUND_POSTERS) { return; }
  frame = window.requestAnimationFrame(time => {
    frame = undefined;
    if (document.hidden) { return; }
    const height = window.innerHeight;
    const scrollTop = window.scrollY;
    if (previousScrollSample && time - previousScrollSample.time <= SCROLL_SAMPLE_WINDOW_MS &&
      scrollTop !== previousScrollSample.top) {
      scrollDirection = Math.sign(scrollTop - previousScrollSample.top);
      lastScrollTime = time;
    }
    previousScrollSample = { top: scrollTop, time };
    const direction = time - lastScrollTime <= SCROLL_SAMPLE_WINDOW_MS ? scrollDirection : 0;
    const behindPenalty = Math.min(320, height / 2);
    // Prefer nearby cards the user is approaching while keeping a bounded
    // distance penalty so cards on the other side can still warm up.
    const candidates = [...queued].flatMap(request => {
      const { top, bottom, left, right, width, height: tileHeight } = request.tile.getBoundingClientRect();
      // A fling can move queued cards away before the observer reports
      // their exit. Save this batch for the rows that are still nearby.
      if (width <= 0 || tileHeight <= 0 || bottom <= -GRID_POSTER_RELEASE_BEHIND_PX ||
          top >= height + GRID_POSTER_PRELOAD_AHEAD_PX ||
          left >= window.innerWidth || right <= 0) { return []; }
      const side = top >= height ? 1 : bottom <= 0 ? -1 : 0;
      const penalty = side !== 0 && side === -direction ? behindPenalty : 0;
      return [{ request, distance: Math.max(top - height, -bottom, 0) + penalty }];
    });
    candidates.sort((a, b) => a.distance - b.distance);
    const available = MAX_BACKGROUND_POSTERS - activeBackground.size;
    for (const { request } of candidates.slice(0, available)) {
      queued.delete(request);
      const timeout = window.setTimeout(() => releaseBackground(request), BACKGROUND_SLOT_TIMEOUT_MS);
      activeBackground.set(request, timeout);
      request.start();
    }
    // A slow download or browser decode must not hold up later rows.
    if (candidates.length > available) {
      nextBatchTimer = window.setTimeout(() => {
        nextBatchTimer = undefined;
        schedule();
      }, BACKGROUND_BATCH_INTERVAL_MS);
    } else if (queued.size === 0) {
      removeQueueListeners();
    }
    // Wait for scroll, resize, or a new observer entry when the queue only
    // contains cards outside the live preload window. Polling cannot help.
  });
};

const releaseBackground = (request: PosterRequest) => {
  const timeout = activeBackground.get(request);
  if (timeout === undefined) { return; }
  window.clearTimeout(timeout);
  activeBackground.delete(request);
  schedule();
};

const cancelScheduledBatch = () => {
  if (frame !== undefined) {
    window.cancelAnimationFrame(frame);
    frame = undefined;
  }
  if (nextBatchTimer !== undefined) {
    window.clearTimeout(nextBatchTimer);
    nextBatchTimer = undefined;
  }
};

const onVisibilityChange = () => {
  if (document.hidden) { cancelScheduledBatch(); }
  else { schedule(); }
};

const addQueueListeners = () => {
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('scroll', schedule, { passive: true, capture: true });
  window.addEventListener('resize', schedule, { passive: true });
};

const removeQueueListeners = () => {
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('scroll', schedule, true);
  window.removeEventListener('resize', schedule);
};

const remove = (request: PosterRequest) => {
  queued.delete(request);
  if (queued.size > 0) { return; }
  cancelScheduledBatch();
  removeQueueListeners();
};

export default function useGridPosterRequest({
  source,
  tileRef,
  limited,
  nearby,
  immediate,
}: {
  source?: string
  tileRef: RefObject<HTMLAnchorElement | null>
  limited: boolean
  nearby: boolean
  immediate: boolean
}) {
  const requestRef = useRef<PosterRequest | undefined>(undefined);
  const [startedSource, setStartedSource] = useState<string>();

  useEffect(() => {
    const anchor = tileRef.current;
    if (!limited || !source || !anchor) { return; }
    const tile = anchor.closest<HTMLElement>('[data-media-smart-preview-card]')?.parentElement ?? anchor;
    const request: PosterRequest = {
      tile,
      started: false,
      start: () => {
        request.started = true;
        setStartedSource(source);
      },
    };
    requestRef.current = request;
    return () => {
      remove(request);
      releaseBackground(request);
      requestRef.current = undefined;
    };
  }, [limited, source, tileRef]);

  useEffect(() => {
    const request = requestRef.current;
    if (!request) { return; }
    if (immediate) {
      if (!request.started) { request.start(); }
      remove(request);
      releaseBackground(request);
    } else if (!request.started && nearby) {
      if (queued.size === 0) {
        addQueueListeners();
      }
      queued.add(request);
      schedule();
    } else if (!request.started) {
      remove(request);
    }
  }, [immediate, limited, nearby, source]);

  const onPosterSettled = useCallback(() => {
    const request = requestRef.current;
    if (request) { releaseBackground(request); }
  }, []);
  return { canRequestPoster: !limited || immediate || startedSource === source, onPosterSettled };
}
