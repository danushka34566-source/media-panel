import { redirect } from 'next/navigation';
import {
  getMediaNoStore,
  getUniqueCategoriesCached,
  getUniqueFilmsCached,
  getUniquePerformersCached,

  getUniqueStudiosCached,
  getUniqueTagsCached,
  getUniqueVideoContentTypesCached,
} from '@/media/cache';
import { PATH_ADMIN } from '@/app/path';
import MediaEditPageClient from '@/media/MediaEditPageClient';



import { getAlbumsWithMeta, getAlbumTitlesForMedia } from '@/album/query';

import { getLocalPagePath } from '@/utility/url';

export default async function MediaEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ photoId: string }>
  searchParams: Promise<{ returnTo?: string | string[] }>
}) {
  const { photoId } = await params;
  const returnTo = getLocalPagePath((await searchParams).returnTo);

  const [
    photo,
    photoAlbumTitles,
    albums,
    uniqueTags,
    uniqueCategories,
    uniqueStudios,
    uniquePerformers,
    uniqueContentTypes,

    uniqueFilms,
  ] = await Promise.all([
    getMediaNoStore(photoId, true),
    getAlbumTitlesForMedia(photoId),
    getAlbumsWithMeta(),
    getUniqueTagsCached(),
    getUniqueCategoriesCached(),
    getUniqueStudiosCached(),
    getUniquePerformersCached(),
    getUniqueVideoContentTypesCached(),
    getUniqueFilmsCached(),
  ]);

  if (!photo) { redirect(PATH_ADMIN); }

  



  return (
    <MediaEditPageClient {...{
      photo,
      photoAlbumTitles,
      albums,
      uniqueTags,
      uniqueCategories,
      uniqueStudios,
      uniquePerformers,
      uniqueContentTypes,

      uniqueFilms,


      returnTo,
    }} />
  );
};

