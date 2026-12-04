import { PATH_ROOT } from '@/app/path';
import { redirect } from 'next/navigation';
import type { getMediaMetaCached, getMediaNearIdCached } from './cache';
import type { Media } from '.';

export async function resolveCollectionMediaDetail(
  nearby: ReturnType<typeof getMediaNearIdCached>,
  metadata: ReturnType<typeof getMediaMetaCached>,
  getCanonicalMetadata?: (photo: Media) => ReturnType<typeof getMediaMetaCached> | undefined,
) {
  // A metadata failure should still reach the route's error boundary for a
  // real item. Observe it early so a missing item can redirect safely.
  void metadata.catch(() => undefined);
  const { photo, ...navigation } = await nearby;
  if (!photo) { redirect(PATH_ROOT); }
  const collectionMetadata = getCanonicalMetadata?.(photo) ?? metadata;
  if (collectionMetadata !== metadata) { void collectionMetadata.catch(() => undefined); }
  return { photo, ...navigation, collectionMetadata };
}
