import {
  AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand,
  DeleteObjectCommand, HeadObjectCommand, PutObjectCommand, UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { CURRENT_STORAGE } from '@/app/config';
import { storageAvailability } from '@/configuration/private-runtime';
import { cloudflareR2Client, CLOUDFLARE_R2_BASE_URL_PUBLIC } from '@/platforms/storage/cloudflare-r2';
import {
  driveCreatePresignedUpload, driveDelete, driveFinalizeUpload, driveKeyFromUrl,
  driveList, driveServerMultipart,
} from '@/platforms/storage/drive-gateway';

export type UploadStorage = 'drive' | 'cloudflare-r2';
export type Asset = { key: string; size: number; mime: string };
export type CompletedPart = { partNumber: number; etag: string };

const bucket = () => process.env.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET ?? '';
const r2 = cloudflareR2Client;
const urlTtl = 15 * 60;

export async function desktopUploadStorage(): Promise<UploadStorage | undefined> {
  const storage = await storageAvailability();
  if (CURRENT_STORAGE === 'drive' && storage.drive) return 'drive';
  if (CURRENT_STORAGE === 'cloudflare-r2' && storage.r2 &&
      CLOUDFLARE_R2_BASE_URL_PUBLIC) return 'cloudflare-r2';
}

export async function statAsset(storage: UploadStorage, { key }: Asset) {
  if (storage === 'drive') {
    const entry = (await driveList(key, 10)).find(item => item.fileName === key);
    return entry && typeof entry.sizeBytes === 'number' && driveKeyFromUrl(entry.url) === key
      ? { size: entry.sizeBytes, url: entry.url } : undefined;
  }
  try {
    const object = await r2().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
    return { size: object.ContentLength, url: `${CLOUDFLARE_R2_BASE_URL_PUBLIC}/${key}` };
  } catch (error) {
    if (typeof error === 'object' && error && '$metadata' in error &&
        (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404) return;
    throw error;
  }
}

export async function createMultipart(storage: UploadStorage, asset: Asset) {
  const uploadId = storage === 'drive'
    ? (await driveServerMultipart({ action: 'start', key: asset.key, contentType: asset.mime })).uploadId
    : (await r2().send(new CreateMultipartUploadCommand({
      Bucket: bucket(), Key: asset.key, ContentType: asset.mime,
    }))).UploadId;
  if (!uploadId) throw new Error('Storage did not assign an upload ID');
  return uploadId;
}

export async function grantPart(
  storage: UploadStorage, asset: Asset,
  multipart?: { uploadId: string; partNumber: number; size: number },
  checksum?: string,
): Promise<{ url: string; headers: Record<string, string> }> {
  const mediaHeaders: Record<string, string> = multipart ? {} : { 'Content-Type': asset.mime };
  const input = { Bucket: bucket(), Key: asset.key };
  if (storage === 'drive') {
    const signed = multipart ? await driveServerMultipart({
      action: 'part', key: asset.key, uploadId: multipart.uploadId, partNumber: multipart.partNumber,
    }) : await driveCreatePresignedUpload(asset.key, asset.mime);
    if (!signed.url) throw new Error('Drive did not grant a transfer');
    return { url: signed.url, headers: mediaHeaders };
  }
  // The desktop supplies the bytes later. Let R2 verify the actual part checksum.
  const client = r2({ requestChecksumCalculation: 'WHEN_REQUIRED' });
  const integrity = checksum ? { ContentMD5: checksum } : {};
  const options = {
    expiresIn: urlTtl,
    signableHeaders: new Set(['content-length', 'content-type', 'content-md5']),
  };
  const url = multipart
    ? await getSignedUrl(client, new UploadPartCommand({
      ...input, ...integrity, UploadId: multipart.uploadId,
      PartNumber: multipart.partNumber, ContentLength: multipart.size,
    }), options)
    : await getSignedUrl(client, new PutObjectCommand({
      ...input, ...integrity, ContentLength: asset.size, ContentType: asset.mime,
    }), options);
  return { url, headers: { ...mediaHeaders, ...(checksum ? { 'Content-MD5': checksum } : {}) } };
}

export async function finalizeAsset(
  storage: UploadStorage, asset: Asset, uploadId: string | undefined, parts: CompletedPart[],
) {
  const previous = await statAsset(storage, asset);
  if (previous?.size === asset.size) return previous;
  try {
    if (uploadId) {
      if (storage === 'drive') {
        await driveServerMultipart({ action: 'complete', key: asset.key, uploadId, parts });
      } else {
        await r2().send(new CompleteMultipartUploadCommand({
          Bucket: bucket(), Key: asset.key, UploadId: uploadId,
          MultipartUpload: { Parts: parts.map(part => ({ PartNumber: part.partNumber, ETag: part.etag })) },
        }));
      }
    } else if (storage === 'drive') {
      await driveFinalizeUpload(asset.key);
    }
  } catch (error) {
    const result = await statAsset(storage, asset);
    if (result?.size === asset.size) return result;
    throw error;
  }
  return statAsset(storage, asset);
}

export async function removeAsset(storage: UploadStorage, asset: Asset, uploadId?: string) {
  if (uploadId) {
    if (storage === 'drive') {
      await driveServerMultipart({ action: 'abort', key: asset.key, uploadId }).catch(() => undefined);
    } else {
      await r2().send(new AbortMultipartUploadCommand({
        Bucket: bucket(), Key: asset.key, UploadId: uploadId,
      })).catch(() => undefined);
    }
  }
  if (storage === 'drive') {
    const object = await statAsset(storage, asset);
    if (object) await driveDelete(object.url);
  } else {
    await r2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: asset.key }));
  }
}
