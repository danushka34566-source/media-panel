'use client';

import AdminChildPage from '@/components/AdminChildPage';
import { PATH_ADMIN_UPLOADS } from '@/app/path';
import {
  MediaFormData,
  generateTakenAtFields,
} from './form';
import MediaForm from './form/MediaForm';
import { Tags } from '@/tag';
import useMediaFormParent from './form/useMediaFormParent';

import { useMemo } from 'react';

import { Films } from '@/film';
import { Albums } from '@/album';

export default function UploadPageClient({
  blobId,
  formDataFromExif,
  albums,
  uniqueTags,
  uniqueCategories,

  uniqueFilms,



}: {
  blobId?: string
  formDataFromExif: Partial<MediaFormData>
  albums: Albums
  uniqueTags: Tags
  uniqueCategories: { category: string, count: number, lastModified: Date }[]

  uniqueFilms: Films



}) {
  const {
    pending,
    setIsPending,
    updatedTitle,
    setUpdatedTitle,



  } = useMediaFormParent();

  const initialMediaForm = useMemo(() => ({
    ...formDataFromExif,
    // Generate missing dates on client to avoid timezone issues
    ...generateTakenAtFields(formDataFromExif),
  }), [formDataFromExif]);

  return (
    <AdminChildPage
      backPath={PATH_ADMIN_UPLOADS}
      backLabel="Uploads"
      breadcrumb={pending && updatedTitle
        ? updatedTitle
        : blobId}
      breadcrumbEllipsis

      isLoading={pending}
    >
      <MediaForm
        initialMediaForm={initialMediaForm}
        albums={albums}
        uniqueTags={uniqueTags}
        uniqueCategories={uniqueCategories}

        uniqueFilms={uniqueFilms}


        onTitleChange={setUpdatedTitle}
        onFormStatusChange={setIsPending}

      />
    </AdminChildPage>
  );
}
