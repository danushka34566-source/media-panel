import {
  descriptionForMedia,
  titleForMedia,
} from '@/media';
import { Metadata } from 'next/types';
import { absolutePathForMedia, absolutePathForMediaImage } from '@/app/path';
import MediaDetailPage from '@/media/MediaDetailPage';
import { resolveCollectionMediaDetail } from '@/media/collection-media-detail';
import { getMediaMetaCached } from '@/media/cache';
import { MediaStringEntityHeader } from '@/media/MediaStringEntity';
import { getStringEntityMediaNearIdCached, getStringEntityPath } from '@/media/stringEntityPage';

interface MediaPerformerProps {
  params: Promise<{ photoId: string, performer: string }>
}

export async function generateMetadata({
  params,
}: MediaPerformerProps): Promise<Metadata> {
  const { photoId, performer: performerParam } = await params;
  const performer = decodeURIComponent(performerParam);
  const { photo } = await getStringEntityMediaNearIdCached(photoId, 'performer', performer);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, performer });

  return {
    title,
    description: descriptionHtml,
    openGraph: { title, images, description, url },
    twitter: { title, description, images, card: 'summary_large_image' },
  };
}

export default async function MediaPerformerPage({ params }: MediaPerformerProps) {
  const { photoId, performer: performerParam } = await params;
  const performer = decodeURIComponent(performerParam);
  const { photo, photos, photosGrid, indexNumber, collectionMetadata } =
    await resolveCollectionMediaDetail(
      getStringEntityMediaNearIdCached(photoId, 'performer', performer),
      getMediaMetaCached({ performer }),
    );

  return (
    <MediaDetailPage
      photo={photo}
      photos={photos}
      photosGrid={photosGrid}
      performer={performer}
      indexNumber={indexNumber}
      collectionMetadata={collectionMetadata}
      headerOverride={({ count, dateRange }) =>
        <MediaStringEntityHeader
          kind="performer"
          value={performer}
          path={getStringEntityPath('performer', performer)}
          photos={photos}
          selectedMedia={photo}
          indexNumber={indexNumber}
          count={count}
          dateRange={dateRange}
          includeShareButton
          categoryProps={{ performer }}
        />
      }
    />
  );
}
