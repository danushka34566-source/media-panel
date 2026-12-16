'use client';

import { clsx } from 'clsx/lite';
import { Media, MediaDateRangePostgres, formattedDateRangeForMedia, titleForMedia } from '.';
import { MediaSetCategory } from '../category';
import ShareButton from '@/share/ShareButton';
import AnimateItems from '@/components/AnimateItems';
import { Fragment, type ReactNode } from 'react';
import DivDebugBaselineGrid from '@/components/DivDebugBaselineGrid';
import MediaPrevNextActions from './MediaPrevNextActions';
import type { AdjacentMediaNavigation } from './detail-navigation';
import ResponsiveText from '@/components/primitives/ResponsiveText';

import { GRID_GAP_CLASSNAME } from '@/components';
import { useAppText } from '@/i18n/state/client';
import type { SortBy } from './sort';

export default function MediaHeader({
  photos,
  selectedMedia,
  navigation,
  deferredNavigation,
  entity,
  entityVerb: _entityVerb,
  entityDescription,
  entitySubhead,
  indexNumber,
  count,
  dateRange,
  richContent,

  includeShareButton,
  sortBy,
  shuffleSeed,
  query,
  ...categories
}: {
  photos: Media[]
  selectedMedia?: Media
  navigation?: AdjacentMediaNavigation
  deferredNavigation?: Promise<AdjacentMediaNavigation>
  entity?: ReactNode
  entityVerb?: string
  entityDescription?: string
  entitySubhead?: string
  indexNumber?: number
  count?: number
  dateRange?: MediaDateRangePostgres
  richContent?: ReactNode

  includeShareButton?: boolean
  sortBy?: SortBy
  shuffleSeed?: string
  query?: string
} & MediaSetCategory) {


  const appText = useAppText();
  const entityVerb = _entityVerb ?? appText.photo.photo.toLocaleUpperCase();

  const { start, end } = formattedDateRangeForMedia(photos, dateRange);

  const selectedMediaIndex = selectedMedia
    ? photos.findIndex(photo => photo.id === selectedMedia.id)
    : undefined;

  const paginationIndex = indexNumber ?? ((selectedMediaIndex ?? 0) + 1);
  const paginationCount = count ?? photos.length;

  const headerType = selectedMediaIndex === undefined
    ? 'photo-set'
    : entity
      ? 'photo-detail-with-entity'
      : 'photo-detail';

  const renderPrevNext =
    <MediaPrevNextActions key={selectedMedia?.id} {...{
      photo: selectedMedia,
      photos,
      navigation,
      deferredNavigation,

      sortBy,
      shuffleSeed,
      query,
      ...categories,
    }} />;

  const renderDateRange =
    <span className="text-dim uppercase text-right">
      {start === end
        ? start
        : <>{end}<br />&ndash; {start}</>}
    </span>;

  const renderContentA = entity
    ? <div>
      <div>{entity}</div>
      {entitySubhead &&
        <div className="text-dim whitespace-normal">
          {entitySubhead}
        </div>}
    </div>
    : (
      selectedMedia !== undefined &&
        <span className="uppercase font-bold break-all whitespace-normal">
          {titleForMedia(selectedMedia, true)}
        </span>);

  const renderBlock = (content: ReactNode) =>
    <DivDebugBaselineGrid
      className={clsx(
        'grid',
        GRID_GAP_CLASSNAME,
        'items-start',
        'grid-cols-4',
        'lg:grid-cols-6',
      )}
    >
      {content}
    </DivDebugBaselineGrid>;

  return (
    <div>
      <AnimateItems
        type="bottom"
        distanceOffset={10}
        animateOnFirstLoadOnly
        items={[<Fragment key="MediaHeader">
          {renderBlock(<>
            {/* Content A: Filter Set or Media Title */}
            <div className={clsx(
              'inline-flex uppercase',
              headerType === 'photo-set'
                ? 'col-span-2 lg:col-span-3'
                : headerType === 'photo-detail-with-entity'
                  ? 'col-span-2 lg:col-span-3'
                  : 'col-span-3 sm:col-span-3 lg:col-span-5 w-[110%] xl:w-full',
            )}>
              {headerType === 'photo-detail-with-entity'
                ? renderContentA
              // Necessary for title truncation
                : <h1 className={clsx(
                  'w-full break-all whitespace-normal',
                  headerType !== 'photo-detail' && 'pr-1 sm:pr-2',
                )}>
                  {renderContentA}
                </h1>}
            </div>
            {/* Content B: Filter Set Meta or Media Pagination */}
            <div className={clsx(
              'inline-flex gap-1 self-start',
              'uppercase text-dim',
              headerType === 'photo-set'
                ? 'col-span-2 sm:col-span-1 lg:col-span-2'
                : headerType === 'photo-detail-with-entity'
                  ? 'col-span-1 lg:col-span-2'
                  : 'hidden!',
            )}>
              {entity && <>
                {headerType === 'photo-set'
                  ? <>
                    {entityDescription}
                    {includeShareButton &&
                    <ShareButton {...{
                      photos,
                      ...categories,
                      count,
                      dateRange,
                      className: 'translate-x-[1px] translate-y-[1.5px] w-4',
                      prefetch: true,
                      dim: true,
                    }} />}
                  </>
                  : <ResponsiveText
                    shortText={appText.utility.paginate(
                      paginationIndex,
                      paginationCount,
                    )}
                  >
                    {appText.utility.paginateAction(
                      paginationIndex,
                      paginationCount,
                      entityVerb)}
                  </ResponsiveText>}
              </>}
            </div>
            {/* Content C: Nav */}
            <div className={clsx(
              headerType === 'photo-set'
                ? 'hidden sm:flex'
                : 'flex',
              'justify-end',
              // Make full height for prev/next symbols
              'max-sm:h-full',
            )}>
              {selectedMedia
                ? renderPrevNext
                : renderDateRange}
            </div>
          </>)}
          {richContent && renderBlock(
            <div className={clsx(
            // Use 2/3 or 3/4 grid on larger screens
              'col-span-4',
              'lg:col-span-4',
              'mt-12',
            )}>
              {richContent}
            </div>,
          )}
        </Fragment>]}
      />
    </div>
  );
}
