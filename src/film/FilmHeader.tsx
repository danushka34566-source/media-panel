'use client';

import { Media, MediaDateRangePostgres } from '@/media';
import { descriptionForFilmMedia } from '.';
import MediaHeader from '@/media/MediaHeader';
import MediaFilm from '@/film/MediaFilm';


import { useAppText } from '@/i18n/state/client';

export default function FilmHeader({
  film,
  photos,
  selectedMedia,
  indexNumber,
  count,
  dateRange,
}: {
  film: string
  photos: Media[]
  selectedMedia?: Media
  indexNumber?: number
  count?: number
  dateRange?: MediaDateRangePostgres
}) {




  const appText = useAppText();

  return (
    <MediaHeader
      film={film}
      entity={<MediaFilm
        film={film}


        hoverType="none"
      />}
      entityDescription={descriptionForFilmMedia(
        photos,
        appText,
        undefined,
        count,
        dateRange,
      )}
      photos={photos}
      selectedMedia={selectedMedia}
      indexNumber={indexNumber}
      count={count}
      dateRange={dateRange}

      includeShareButton
    />
  );
}
