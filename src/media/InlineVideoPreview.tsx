'use client';

import { clsx } from 'clsx/lite';
import { startTransition, useEffect, useRef, useState } from 'react';
import useVideoPreviewRecovery from './useVideoPreviewRecovery';
import { releaseVideoElement } from './release-video-element';

export default function InlineVideoPreview({
  src,
  active,
  play = active,
  priority = false,
  onError,
  onPrepared,
  onPlaying,
}: {
  src: string
  active: boolean
  play?: boolean
  priority?: boolean
  onError: () => void
  onPrepared?: () => boolean
  onPlaying?: () => void
}) {
  const [isReady, setIsReady] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const hasReportedPreparedRef = useRef(false);
  const recovery = useVideoPreviewRecovery({
    videoRef: ref,
    active: play,
    recoverWhileInactive: true,
    src,
    onFatalError: onError,
  });
  useEffect(() => {
    const video = ref.current;
    return () => releaseVideoElement(video);
  }, []);
  const revealFrame = () => {
    if (priority) { setIsReady(true); }
    else { startTransition(() => setIsReady(true)); }
  };
  const reportPreparedFrame = () => {
    // Several decoder slots commonly report readiness in the same task.
    // Painting those frames is non-urgent and must not starve user input.
    revealFrame();
    if (hasReportedPreparedRef.current) {
      recovery.onCanPlay();
      return;
    }
    hasReportedPreparedRef.current = true;
    const shouldPlayImmediately = onPrepared?.() ?? play;
    recovery.onLoadedData(shouldPlayImmediately);
  };
  return <video
    ref={ref}
    className={clsx(
      'absolute inset-0 w-full h-full object-cover',
      'transition-opacity duration-150',
      isReady && active ? 'opacity-100' : 'opacity-0',
    )}
    playsInline
    muted
    loop
    autoPlay={play}
    disablePictureInPicture
    disableRemotePlayback
    preload="auto"
    src={src}
    onLoadStart={() => {
      setIsReady(false);
      hasReportedPreparedRef.current = false;
      recovery.onLoadStart();
    }}
    onLoadedData={reportPreparedFrame}
    onProgress={recovery.onProgress}
    // Some mobile resume/cache paths surface canplay without React observing
    // the earlier loadeddata event. Treat either event as a decoded frame so
    // the queue cannot leave a ready preview paused and unaccounted for.
    onCanPlay={reportPreparedFrame}
    onPlaying={() => {
      revealFrame();
      if (!hasReportedPreparedRef.current) {
        hasReportedPreparedRef.current = true;
        onPrepared?.();
      }
      recovery.onPlaying();
      onPlaying?.();
    }}
    // Once a frame has decoded, leave it painted while the next segment
    // buffers. Making the video transparent here exposed a blank poster and
    // looked as if a still-playing preview had disappeared.
    onWaiting={() => undefined}
    onStalled={() => {
      recovery.onStalled();
    }}
    onError={() => {
      setIsReady(false);
      recovery.onError();
    }}
  />;
}
