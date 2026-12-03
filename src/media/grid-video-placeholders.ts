import sharp from 'sharp';
import { mapWithConcurrency } from '@/utility/concurrency';
import type { Media } from '.';

const WEBP_PREFIX = 'data:image/webp;base64,';
const MAX_PLACEHOLDER_EDGE = 192;

export const compactGridVideoPlaceholders = (photos: Media[], primaryId?: string) =>
  mapWithConcurrency(photos, 4, async photo => {
    const { blurData, mediaType, posterUrl } = photo;
    if (photo.id === primaryId || mediaType !== 'video' || !posterUrl ||
      !blurData?.startsWith(WEBP_PREFIX) ||
      blurData.length < 6000 || blurData.length > 64_000) {
      return photo;
    }

    try {
      const original = Buffer.from(blurData.slice(WEBP_PREFIX.length), 'base64');
      const smaller = await sharp(original, { limitInputPixels: 2_000_000 })
        .resize({
          width: MAX_PLACEHOLDER_EDGE,
          height: MAX_PLACEHOLDER_EDGE,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 55, effort: 1 })
        .toBuffer();
      return smaller.length < original.length
        ? { ...photo, blurData: WEBP_PREFIX + smaller.toString('base64') }
        : photo;
    } catch {
      // Keep the stored placeholder if the fallback cannot be transformed.
      return photo;
    }
  });
