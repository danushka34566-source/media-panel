import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { mapWithConcurrency } from '@/utility/concurrency';
import type { Media } from '.';

const WEBP_PREFIX = 'data:image/webp;base64,';
const MAX_PLACEHOLDER_EDGE = 192;
const MAX_CACHED_PLACEHOLDERS = 256;
const resizedPlaceholders = new Map<string, Promise<string | undefined>>();

const resizePlaceholder = (blurData: string) => {
  // Adjacent detail windows and the grid often use the same stored image.
  // Hash the bytes so replacing a poster cannot reuse its old placeholder.
  const key = createHash('sha256').update(blurData).digest('hex');
  const cached = resizedPlaceholders.get(key);
  if (cached) {
    resizedPlaceholders.delete(key);
    resizedPlaceholders.set(key, cached);
    return cached;
  }

  const work = (async () => {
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
      ? WEBP_PREFIX + smaller.toString('base64')
      : undefined;
  })().catch(() => {
    // Keep the stored placeholder on failure and allow a later retry.
    if (resizedPlaceholders.get(key) === work) { resizedPlaceholders.delete(key); }
    return undefined;
  });
  resizedPlaceholders.set(key, work);
  if (resizedPlaceholders.size > MAX_CACHED_PLACEHOLDERS) {
    const oldest = resizedPlaceholders.keys().next();
    if (!oldest.done) { resizedPlaceholders.delete(oldest.value); }
  }
  return work;
};

export const compactGridVideoPlaceholders = (photos: Media[], primaryId?: string) =>
  mapWithConcurrency(photos, 4, async photo => {
    const { blurData, mediaType, posterUrl } = photo;
    if (photo.id === primaryId || mediaType !== 'video' || !posterUrl ||
      !blurData?.startsWith(WEBP_PREFIX) ||
      blurData.length < 6000 || blurData.length > 64_000) {
      return photo;
    }

    const compressed = await resizePlaceholder(blurData);
    return compressed ? { ...photo, blurData: compressed } : photo;
  });
