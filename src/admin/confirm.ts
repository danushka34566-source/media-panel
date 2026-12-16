import { Media } from '@/media';
export const syncMediaConfirmText = (photo: Media) =>
  ['Sync', photo.title ? '\u0022' + photo.title + '\u0022' : undefined,
    'data from original image file?', 'This action cannot be undone.'].filter(Boolean).join(' ');
