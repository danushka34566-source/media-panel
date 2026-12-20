export const VIDEO_PREVIEW_VIEWPORT_SETTLED = 'media-preview-viewport-settled';
export const VIDEO_PREVIEW_USER_GESTURE = 'media-preview-user-gesture';
export const VIDEO_PREVIEW_PLAYBACK_ATTRIBUTE = 'data-media-preview-playback';
export const findVideoPreviewPlayer = (element: Element) =>
  element.querySelector<HTMLVideoElement>('video[data-media-preview-player]');

// Native playback must honor revocation before React's next render commits.
// Standalone preview players without a lifecycle owner retain their policy.
export const hasVideoPreviewPlaybackLease = (video: Element) =>
  video.closest(`[${VIDEO_PREVIEW_PLAYBACK_ATTRIBUTE}]`)
    ?.getAttribute(VIDEO_PREVIEW_PLAYBACK_ATTRIBUTE) !== 'false';
