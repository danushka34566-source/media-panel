import {
  RELATED_GRID_MEDIA_TO_SHOW,
  descriptionForMedia,
  titleForMedia,
} from '@/media';
import { Metadata } from 'next/types';
import {
  absolutePathForMedia,
  absolutePathForMediaImage,
} from '@/app/path';
import MediaDetailPage from '@/media/MediaDetailPage';
import { resolveCollectionMediaDetail } from '@/media/collection-media-detail';
import {
  getMediaMetaCached,
  getMediaNearIdCached,
} from '@/media/cache';
import { cache } from 'react';
import {
  formatLensParams,
  getLensMediaFromParams,
  lensFromMedia,
  LensMediaProps,
} from '@/lens';

const getMediaNearIdCachedCached = cache((
  photoId: string,
  make: string | undefined,
  model: string,
) =>
  getMediaNearIdCached(
    photoId, {
      lens: formatLensParams({ make, model }),
      limit: (RELATED_GRID_MEDIA_TO_SHOW * 2) + 1,
    },
  ));

export async function generateMetadata({
  params,
}: LensMediaProps): Promise<Metadata> {
  const { photoId, make, model } = await getLensMediaFromParams(params);

  const { photo } = await getMediaNearIdCachedCached(photoId, make, model);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({
    photo,
    lens: lensFromMedia(photo, { make, model }),
  });

  return {
    title,
    description: descriptionHtml,
    openGraph: {
      title,
      images,
      description,
      url,
    },
    twitter: {
      title,
      description,
      images,
      card: 'summary_large_image',
    },
  };
}

export default async function MediaLensPage({
  params,
}: LensMediaProps) {
  const { photoId, make, model } = await getLensMediaFromParams(params);

  const routeLens = formatLensParams({ make, model });
  const { photo, photos, photosGrid, indexNumber, count, dateRange } =
    await resolveCollectionMediaDetail(
      getMediaNearIdCachedCached(photoId, make, model),
      getMediaMetaCached({ lens: routeLens }),
      photo => {
        const lens = lensFromMedia(photo, { make, model });
        const canonical = formatLensParams(lens);
        if (canonical.make !== routeLens.make || canonical.model !== routeLens.model) {
          return getMediaMetaCached({ lens });
        }
      },
    );

  const lens = lensFromMedia(photo, { make, model });

  return (
    <MediaDetailPage {...{
      photo,
      photos,
      photosGrid,
      lens,
      indexNumber,
      count,
      dateRange,
    }} />
  );
}
