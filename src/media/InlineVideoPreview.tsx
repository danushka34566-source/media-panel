'use client';

import { clsx } from 'clsx/lite';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import useVideoPreviewRecovery from './useVideoPreviewRecovery';
import { releaseVideoElement } from './release-video-element';

const SHARED_PREVIEW_STARTUP_TIMEOUT_MS = 20_000;

export default function InlineVideoPreview({
  src,
  active,
  play = active,
  priority = false,
  sequenceStartup = false,
  onError,
  onPrepared,
  onPlaying,
}: {
  src: string
  active: boolean
  play?: boolean
  priority?: boolean
  sequenceStartup?: boolean
  onError: () => void
  onPrepared?: () => boolean
  onPlaying?: () => void
}) {
  const [hasStartedPlaying, setHasStartedPlaying] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const attachVideo = useCallback((video: HTMLVideoElement | null) => {
    const previous = ref.current;
    if (!video && previous) {
      queueMicrotask(() => {
        // Cached/hidden route DOM can remain connected after refs detach.
        // Release its decoder too; Strict Mode reattachment keeps the source.
        if (ref.current !== previous &&
            (previous.hasAttribute('src') || previous.querySelector('source[src]'))) {
          releaseVideoElement(previous);
        }
      });
    }
    ref.current = video;
    if (!video) { return; }
    if (video.getAttribute('src') !== src) {
      // Activity can reattach the same DOM node without reapplying unchanged
      // props. Restore the source explicitly after releasing its hidden lease.
      video.src = src;
      setHasStartedPlaying(false);
    }
    video.defaultMuted = true;
    video.muted = true;
  }, [src]);
  const hasReportedPreparedRef = useRef(false);
  const recovery = useVideoPreviewRecovery({
    videoRef: ref,
    active: play,
    recoverWhileInactive: true,
    startupTimeoutMs: sequenceStartup ? SHARED_PREVIEW_STARTUP_TIMEOUT_MS : undefined,
    src,
    onFatalError: onError,
  });
  useEffect(() => {
    const video = ref.current;
    return () => {
      // React can replay an effect while keeping the same DOM node. Removing
      // its source then leaves a mounted preview with no stream to play.
      if (video?.isConnected) { video.pause(); }
      else { releaseVideoElement(video); }
    };
  }, []);
  const revealFrame = () => {
    if (hasStartedPlaying) { return; }
    // Revealing an already decoded requested frame is a small, urgent paint.
    // It must not wait behind background grid/pagination transitions.
    if (priority || play) { setHasStartedPlaying(true); }
    else { startTransition(() => setHasStartedPlaying(true)); }
  };
  const reportPlayingFrame = () => {
    revealFrame();
    if (!hasReportedPreparedRef.current) {
      hasReportedPreparedRef.current = true;
      onPrepared?.();
    }
    recovery.onPlaying();
    onPlaying?.();
  };
  const reportPreparedFrame = () => {
    if (hasReportedPreparedRef.current) {
      recovery.onCanPlay();
      return;
    }
    hasReportedPreparedRef.current = true;
    const shouldPlayImmediately = onPrepared?.() ?? play;
    recovery.onLoadedData(shouldPlayImmediately);
  };
  return <video
    data-media-preview-player
    ref={attachVideo}
    className={clsx(
      'media-card-inline-preview absolute inset-0 w-full h-full object-cover pointer-events-none',
      'transition-opacity duration-150',
      hasStartedPlaying && active ? 'opacity-100' : 'opacity-0',
    )}
    aria-hidden="true"
    tabIndex={-1}
    controls={false}
    playsInline
    muted
    loop
    disablePictureInPicture
    disableRemotePlayback
    preload="auto"
    src={src}
    onLoadStart={() => {
      setHasStartedPlaying(false);
      hasReportedPreparedRef.current = false;
      recovery.onLoadStart();
    }}
    onLoadedData={reportPreparedFrame}
    onProgress={recovery.onProgress}
    // Some mobile resume/cache paths surface canplay without React observing
    // the earlier loadeddata event. Treat either event as a decoded frame so
    // the queue cannot leave a ready preview paused and unaccounted for.
    onCanPlay={reportPreparedFrame}
    onPlaying={reportPlayingFrame}
    onTimeUpdate={() => {
      // Cached/resumed media can advance without delivering the initial
      // playing event to React. Recover from real playback progress once,
      // leaving paused preloads behind their posters.
      const video = ref.current;
      if (!hasStartedPlaying && play && video && !video.paused && !video.error &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.currentTime > 0) {
        reportPlayingFrame();
      }
    }}
    onPause={() => {
      if (!play) { setHasStartedPlaying(false); }
      recovery.onPause();
    }}
    // Once a frame has decoded, leave it painted while the next segment
    // buffers. Making the video transparent here exposed a blank poster and
    // looked as if a still-playing preview had disappeared.
    onWaiting={() => undefined}
    onStalled={() => {
      recovery.onStalled();
    }}
    onError={() => {
      setHasStartedPlaying(false);
      recovery.onError();
    }}
  />;
}
