'use client';

import { clsx } from 'clsx/lite';
import AppGrid from '@/components/AppGrid';
import AdminMediaTable from '@/admin/AdminMediaTable';
import PathLoaderButton from '@/components/primitives/PathLoaderButton';
import { PATH_ADMIN_MEDIA, PATH_ADMIN_MEDIA_UPDATES } from '@/app/path';
import { Media } from '@/media';
import { Timezone } from '@/utility/timezone';
import { useAppState } from '@/app/AppState';
import { pluralize } from '@/utility/string';
import IconBroom from '@/components/icons/IconBroom';
import ResponsiveText from '@/components/primitives/ResponsiveText';
import { useAppText } from '@/i18n/state/client';

import AdminPagination from './AdminPagination';
import ErrorNote from '@/components/ErrorNote';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

const pathForAdminMediaPage = (pageNumber: number) =>
  pageNumber <= 1
    ? PATH_ADMIN_MEDIA
    : `${PATH_ADMIN_MEDIA}?page=${pageNumber}`;

export default function AdminMediaClient({
  photos,
  photosCount,
  photosCountNeedsSync,

  pageNumber,
  pageSize,
  timezone,

}: {
  photos: Media[] | undefined
  photosCount: number | undefined
  photosCountNeedsSync: number | undefined

  pageNumber: number
  pageSize: number
  timezone: Timezone

}) {
  const { uploadState: { isUploading } } = useAppState();
  const appText = useAppText();
  const router = useRouter();
  const [isRefreshing, startRefresh] = useTransition();
  const hasUpdates =
    photosCountNeedsSync !== undefined && photosCountNeedsSync > 0;
  const loadError = photos === undefined
    ? 'Unable to load the media list.'
    : [
      photosCount === undefined && 'Media total unavailable.',
      photosCountNeedsSync === undefined && 'Update count unavailable.',
    ].filter(Boolean).join(' ');

  return (
    <AppGrid
      contentMain={
        <div className="space-y-4">
          {hasUpdates &&
          <div className="flex justify-end gap-4">

            {hasUpdates &&
              <PathLoaderButton
                path={PATH_ADMIN_MEDIA_UPDATES}
                icon={<IconBroom
                  size={18}
                  className="translate-x-[-1px]"
                />}
                tooltip={(
                  pluralize(
                    photosCountNeedsSync,
                    appText.photo.photo,
                    appText.photo.photoPlural.toLocaleLowerCase(),
                  ) +
                  ' missing data or AI-generated text'
                )}
                className={clsx(
                  'text-blue-600 dark:text-blue-400',
                  'border border-blue-200 dark:border-blue-800/60',
                  'active:bg-blue-50 dark:active:bg-blue-950/50',
                  'disabled:bg-blue-50 dark:disabled:bg-blue-950/50',
                  isUploading && 'hidden md:inline-flex',
                )}
                spinnerColor="text"
                spinnerClassName="text-blue-200 dark:text-blue-600/40"
                hideText="never"
              >
                <ResponsiveText shortText={photosCountNeedsSync}>
                  {pluralize(
                    photosCountNeedsSync,
                    appText.admin.update,
                    appText.admin.updatePlural,
                  )}
                </ResponsiveText>
              </PathLoaderButton>}
          </div>}
          {loadError && <ErrorNote>
            {loadError}{' '}
            <button
              type="button"
              className="underline underline-offset-3"
              disabled={isRefreshing}
              onClick={() => startRefresh(() => router.refresh())}
            >
              {isRefreshing ? 'Retrying…' : 'Try again'}
            </button>
          </ErrorNote>}
          {/* Use custom spacing to address gap/space-y compatibility quirks */}
          {photos && <div className="space-y-[6px] sm:space-y-[10px]">
            <AdminMediaTable
              photos={photos}

              timezone={timezone}
            />
            {photosCount !== undefined && <AdminPagination
              page={pageNumber}
              pageSize={pageSize}
              total={photosCount}
              hrefForPage={pathForAdminMediaPage}
            />}
          </div>}
        </div>}
    />
  );
}
