import { PARAM_UPLOAD_ORIGINAL_NAME, PARAM_UPLOAD_TITLE, PATH_ADMIN } from '@/app/path';
import { extractImageDataFromBlobPath } from '@/media/server';
import { redirect } from 'next/navigation';
import {
  getUniqueCategoriesCached,
  getUniqueFilmsCached,

  getUniqueTagsCached,
} from '@/media/cache';
import UploadPageClient from '@/media/UploadPageClient';
import {

  BLUR_ENABLED,
} from '@/app/config';
import ErrorNote from '@/components/ErrorNote';
import { getAlbumsWithMeta } from '@/album/query';

import AppGrid from '@/components/AppGrid';
import { z } from 'zod';

export const maxDuration = 60;

interface Params {
  params: Promise<{ uploadPath: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function UploadPage({ params, searchParams }: Params) {
  const uploadPath = (await params).uploadPath;
  if (z.uuid().safeParse(uploadPath).success) {
    const { default: DraftPage } = await import('@/access/uploads/DraftPage');
    return <DraftPage id={uploadPath} />;
  }
  const title = (await searchParams)[PARAM_UPLOAD_TITLE];
  const originalFileNameParam = (await searchParams)[PARAM_UPLOAD_ORIGINAL_NAME];
  const originalFileName = typeof originalFileNameParam === 'string'
    ? originalFileNameParam
    : undefined;

  const [
    albums,

    uniqueFilms,
    uniqueTags,
    uniqueCategories,
    {
      blobId,
      formDataFromExif: _formDataFromExif,


      error,
    },
  ] = await Promise.all([
    getAlbumsWithMeta(),
    getUniqueFilmsCached(),
    getUniqueTagsCached(),
    getUniqueCategoriesCached(),
    extractImageDataFromBlobPath(uploadPath, {
      includeInitialMediaFields: true,
      generateBlurData: BLUR_ENABLED,

    }),
  ]);

  const isDataMissing =
    !_formDataFromExif;

  if (isDataMissing && !error) {
    // Only redirect if there's no error to report
    redirect(PATH_ADMIN);
  }

  const formDataFromExif = _formDataFromExif;



  if (formDataFromExif) {

    if (typeof title === 'string') {
      formDataFromExif.title = title;
    }
    if (originalFileName) {
      formDataFromExif.uploadOriginalFileName = originalFileName;
    }
  }

  return (
    !isDataMissing && formDataFromExif
      ? <UploadPageClient {...{
        blobId,
        formDataFromExif,
        albums,
        uniqueTags,
        uniqueCategories,

        uniqueFilms,



      }} />
      : <AppGrid contentMain={
        <ErrorNote>
          {error ?? 'Unknown error'}
        </ErrorNote>
      }/>
  );
};
