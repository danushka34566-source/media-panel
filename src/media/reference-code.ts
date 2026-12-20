export const MEDIA_REFERENCE_CODE_MAX_LENGTH = 255;
export const MEDIA_REFERENCE_CODE_CONFLICT =
  'This reference code is already assigned to another video.';

export class MediaReferenceCodeError extends Error {}

export const referenceCodeValidationMessage = (value: unknown) => {
  if (value === undefined || value === null || value === '') { return; }
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) {
    return 'Enter a single-line reference code.';
  }
  if (value.trim().length > MEDIA_REFERENCE_CODE_MAX_LENGTH) {
    return `${MEDIA_REFERENCE_CODE_MAX_LENGTH} characters or less`;
  }
};

export const normalizeMediaReferenceCode = (value: unknown) => {
  const error = referenceCodeValidationMessage(value);
  if (error) { throw new MediaReferenceCodeError(error); }
  return typeof value === 'string' ? value.trim() || undefined : undefined;
};

export const referenceCodeActionError = (error: unknown) => {
  if (error instanceof MediaReferenceCodeError) { return error.message; }
  const databaseError = error as { code?: string, constraint?: string } | null;
  if (databaseError?.code === '23505' &&
      databaseError.constraint === 'media_reference_code_unique') {
    return MEDIA_REFERENCE_CODE_CONFLICT;
  }
};
