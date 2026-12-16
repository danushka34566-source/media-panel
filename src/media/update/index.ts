import { Media, MediaDb } from '..';

export interface MediaUpdateStatus { isOutdated: boolean }
export const UPDATE_QUERY_LIMIT = 1000;
export const OUTDATED_UPDATE_AT_THRESHOLD = new Date(Date.UTC(2025, 8, 7, 23, 55, 0));
export const generateMediaUpdateStatus = (photo: MediaDb): MediaUpdateStatus => ({
  isOutdated: photo.updatedAt < OUTDATED_UPDATE_AT_THRESHOLD,
});
export const photoNeedsToBeUpdated = (photo: Media) => photo.updateStatus?.isOutdated;
export const getMediaUpdateStatusText = (photo: Media) => photoNeedsToBeUpdated(photo)
  ? 'Outdated data - sync to update' : 'Sync to update';
export const getMediaUpdateStatusCounts = (photos: Media[]) => ({
  photosCountOutdated: photos.filter(photo => photoNeedsToBeUpdated(photo)).length,
});
export const getMediaBatchUpdateStatusText = (photos: Media[]) => {
  const { photosCountOutdated } = getMediaUpdateStatusCounts(photos);
  return photosCountOutdated ? `${photosCountOutdated} outdated` : '';
};
