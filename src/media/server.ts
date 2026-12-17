import {
  deleteFile,
  deleteFilesWithPrefix,
  getCurrentStorageUrlsForPrefix,
  getFileNamePartsFromStorageUrl,
} from '@/platforms/storage';
import { mapWithConcurrency } from '@/utility/concurrency';
import { fetchWithBypass } from '@/platforms/vercel';
import { getStorageUrlsForMedia } from './storage';

import {
  FujifilmSimulation,
  getFujifilmSimulationFromMakerNote,
} from '@/platforms/fujifilm/simulation';
import { ExifData, ExifParserFactory } from 'ts-exif-parser';
import { MediaFormData } from './form';
import sharp, { Sharp } from 'sharp';
import { isExifForFujifilm } from '@/platforms/fujifilm/server';

import {
  deleteMedia,


} from '@/media/query';
import type { Media } from '.';

import { convertExifToFormData } from './form/server';

import exifr from 'exifr';


const IMAGE_WIDTH_BLUR = 200;
const IMAGE_WIDTH_DEFAULT = 200;
const IMAGE_QUALITY_DEFAULT = 80;
const VIDEO_FILE_EXTENSIONS = [
  'mp4', 'mkv', 'mov', 'm4v', 'webm', 'avi', 'ts', 'm2ts', 'mts',
  'mpg', 'mpeg', 'wmv', 'flv', '3gp', 'ogv',
];
const VIDEO_INLINE_METADATA_MAX_BYTES = 250 * 1024 * 1024;

const getRemoteContentLength = async (url: string) =>
  fetch(url, {
    method: 'HEAD',
    cache: 'no-store',
  })
    .then(response => {
      const contentLength = response.headers.get('content-length');
      return contentLength ? Number(contentLength) : undefined;
    })
    .catch(() => undefined);

export const extractImageDataFromBlobPath = async (
  blobPath: string, {
    includeInitialMediaFields,
    generateBlurData,


  }: {
    includeInitialMediaFields?: boolean
    generateBlurData?: boolean


  } = {},
): Promise<{
  blobId?: string
  formDataFromExif?: Partial<MediaFormData>


  fileBytes?: ArrayBuffer
  error?: string
}> => {
  const url = decodeURIComponent(blobPath);

  const {
    fileExtension: extension,
    fileId: blobId,
    fileName,
    fileNameBase,
  } = getFileNamePartsFromStorageUrl(url);
  const derivedOriginalBase = fileNameBase
    ? fileNameBase
    : undefined;
  const derivedOriginalFileName = derivedOriginalBase
    ? `${derivedOriginalBase}${extension ? `.${extension}` : ''}`
    : fileName;
  const derivedOriginalTitle = derivedOriginalBase
    ? derivedOriginalBase
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    : undefined;
  const isVideo = extension
    ? VIDEO_FILE_EXTENSIONS.includes(extension.toLowerCase())
    : false;

  let dataExif: ExifData | undefined;
  let dataExifr: any | undefined;
  let film: FujifilmSimulation | undefined;

  let blurData: string | undefined;


  let error: string | undefined;

  const videoContentLength = isVideo
    ? await getRemoteContentLength(url)
    : undefined;
  const shouldSkipVideoInlineMetadata =
    isVideo &&
    typeof videoContentLength === 'number' &&
    videoContentLength > VIDEO_INLINE_METADATA_MAX_BYTES;

  if (shouldSkipVideoInlineMetadata) {
    error = 'Video is too large for inline metadata generation';
  }

  const fileBytes = blobPath && !shouldSkipVideoInlineMetadata
    ? await fetch(url, { cache: 'no-store' }).then(res => res.arrayBuffer())
      .catch(e => {
        error = `Error fetching image from ${url}: "${e.message}"`;
        return undefined;
      })
    : undefined;

  try {
    if (fileBytes && !isVideo) {
      const parser = ExifParserFactory.create(Buffer.from(fileBytes));

      // Data for form
      parser.enableBinaryFields(false);
      dataExif = parser.parse();
      dataExifr = await exifr.parse(fileBytes, { xmp: true });

      // Capture film simulation for Fujifilm cameras
      if (isExifForFujifilm(dataExif)) {
        // Parse exif data again with binary fields
        // in order to access MakerNote tag
        parser.enableBinaryFields(true);
        const exifDataBinary = parser.parse();
        const makerNote = exifDataBinary.tags?.MakerNote;
        if (Buffer.isBuffer(makerNote)) {
          film = getFujifilmSimulationFromMakerNote(makerNote);

        }
      }

      if (generateBlurData) {
        blurData = await blurImage(fileBytes);
      }



    }
  } catch (e) {
    error = `Error extracting image data from ${url}: "${e}"`;
  }

  if (error) { console.log(error); }



  const baseFormFields = includeInitialMediaFields
    ? {
      hidden: 'false',
      favorite: 'false',
      extension,
      url,
    }
    : undefined;

  let formDataFromExif: Partial<MediaFormData> | undefined;
  if (dataExif) {
    formDataFromExif = {
      ...baseFormFields,
      ...generateBlurData && { blurData },
      ...convertExifToFormData(dataExif, dataExifr, film),


    };
  } else if (baseFormFields) {
    formDataFromExif = {
      ...baseFormFields,

    };
  }

  if (!formDataFromExif) {
    const fallback: Partial<MediaFormData> = {};
    if (extension) {
      fallback.extension = extension;
    }
    if (derivedOriginalFileName) {
      fallback.uploadOriginalFileName = derivedOriginalFileName;
    }
    if (derivedOriginalTitle) {
      fallback.title = derivedOriginalTitle;
    }
    if (isVideo) {
      fallback.mediaType = 'video';
    }
    if (Object.keys(fallback).length > 0) {
      formDataFromExif = fallback;
    }
  }

  if (formDataFromExif) {
    if (isVideo && !formDataFromExif.mediaType) {
      formDataFromExif.mediaType = 'video';
    }
    if (!formDataFromExif.extension && extension) {
      formDataFromExif.extension = extension;
    }
    if (derivedOriginalFileName) {
      formDataFromExif.uploadOriginalFileName = derivedOriginalFileName;
    }
    if (!formDataFromExif.title && derivedOriginalTitle) {
      formDataFromExif.title = derivedOriginalTitle;
    }
  }

  return {
    blobId,
    ...formDataFromExif && { formDataFromExif },


    fileBytes,
    error,
  };
};

const generateBase64 = async (
  image: ArrayBuffer,
  middleware?: (sharp: Sharp) => Sharp,
) => 
  (middleware ? middleware(sharp(image)) : sharp(image))
    .withMetadata()
    .toFormat('jpeg', { quality: IMAGE_QUALITY_DEFAULT })
    .toBuffer()
    .then(data => `data:image/jpeg;base64,${data.toString('base64')}`);


const blurImage = async (image: ArrayBuffer) => 
  generateBase64(image, sharp => sharp
    .resize(IMAGE_WIDTH_BLUR)
    .modulate({ saturation: 1.15 })
    .blur(4),
  );



export const blurImageFromUrl = async (url: string) => 
  fetchWithBypass(decodeURIComponent(url))
    .then(res => res.arrayBuffer())
    .then(buffer => blurImage(buffer))
    .catch(e => {
      console.log(`Error blurring image from URL (${url})`, e);
      return '';
    });

export const resizeImageToBytes = async (
  image: ArrayBuffer,
  width: number,
  quality = IMAGE_QUALITY_DEFAULT,
) => 
  sharp(image)
    .resize(width)
    .toFormat('jpeg', { quality })
    .toBuffer();


export const deleteMediaAndFiles = async (
  photoId: string,
  photoUrl: string,
  photoPosterUrl?: string | null,
  photoPreviewUrl?: string | null,
) => {
  const { fileNameBase } = getFileNamePartsFromStorageUrl(photoUrl);
  const relatedUrls = await getStorageUrlsForMedia({
    url: photoUrl,
    posterUrl: photoPosterUrl ?? undefined,
    previewUrl: photoPreviewUrl ?? undefined,
  } as Media).catch(() => []);

  const urlsToDelete = Array.from(new Set([
    photoUrl,
    photoPosterUrl ?? undefined,
    photoPreviewUrl ?? undefined,
    ...relatedUrls.map(({ url }) => url),
  ].filter((url): url is string => Boolean(url))));

  await deleteMedia(photoId);

  if (urlsToDelete.length > 0) {
    await mapWithConcurrency(urlsToDelete, 4, url => deleteFile(url));
  }

  if (fileNameBase) {
    await deleteFilesWithPrefix(fileNameBase);
    const remainingAfterPrefixDelete = await getCurrentStorageUrlsForPrefix(fileNameBase)
      .catch(() => []);
    if (remainingAfterPrefixDelete.length > 0) {
      await mapWithConcurrency(
        remainingAfterPrefixDelete,
        4,
        ({ url }) => deleteFile(url),
      );
      const remainingAfterRetry = await getCurrentStorageUrlsForPrefix(fileNameBase)
        .catch(() => []);
      if (remainingAfterRetry.length > 0) {
        throw new Error(
          `Storage cleanup incomplete for ${fileNameBase}: ` +
          `${remainingAfterRetry.length} file(s) still remain`,
        );
      }
    }
  }
};
