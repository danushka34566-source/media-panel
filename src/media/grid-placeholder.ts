import type { Media } from '.';

export const WEBP_PLACEHOLDER_PREFIX = 'data:image/webp;base64,';

export const getResizableGridPlaceholder = ({ blurData, mediaType, posterUrl }: Media) =>
  mediaType === 'video' && posterUrl && blurData?.startsWith(WEBP_PLACEHOLDER_PREFIX) &&
  blurData.length >= 6000 && blurData.length <= 64_000
    ? blurData
    : undefined;
