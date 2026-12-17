import { Media, getMediaThumbnailUrl } from '@/media';
import { ImageResponse } from 'next/og';
import { JSX } from 'react';
import { IS_PREVIEW } from '@/app/config';
import { getOptimizedMediaUrl } from '@/media/storage';
import { privateRuntimeSettings } from '@/configuration/private-runtime';

const isNextImageReadyBasedOnMedia = async (
  photos: Media[],
): Promise<boolean> =>
  photos.length > 0 &&
  fetch(getOptimizedMediaUrl({
    imageUrl: getMediaThumbnailUrl(photos[0]),
    size: 640,
    addBypassSecret: IS_PREVIEW,
    bypassSecret: IS_PREVIEW ? (await privateRuntimeSettings()).VERCEL_AUTOMATION_BYPASS_SECRET : undefined,
  }))
    .then(response => response.ok)
    .catch(() => false);

export const safeMediaImageResponse = async (
  photos: Media[],
  jsx: (isNextImageReady: boolean) => JSX.Element,
  options: ConstructorParameters<typeof ImageResponse>[1],
) => {
  // Make sure next/image can be reached from absolute urls,
  // which may not exist on first pre-render
  const isNextImageReady = await isNextImageReadyBasedOnMedia(photos);

  return new ImageResponse(
    jsx(isNextImageReady),
    options,
  );
};
