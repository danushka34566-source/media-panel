import { z } from 'zod';
import type { PoolClient } from 'pg';
import { query, sqlInTransaction, withPostgresTransaction } from '@/platforms/postgres';
import { safelyQuery } from '@/db/query';
import { insertMediaWithSql } from '@/media/query';
import { generateLocalNaivePostgresString, generateLocalPostgresString } from '@/utility/date';
import { generateMediaNanoid } from '@/utility/nanoid';
import { assignProcessor, ensureProcessorDevices } from '@/access/processor-devices';
import {
  type Asset, type CompletedPart, type UploadStorage,
  createMultipart, desktopUploadStorage, finalizeAsset, grantPart, removeAsset,
} from './storage';

export const PART_SIZE = 16 * 1024 * 1024;
export const MULTIPART_THRESHOLD = 48 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024 * 1024;

const assetNames = ['source'] as const;
type AssetName = typeof assetNames[number];
const assetName = z.enum(assetNames);
const bytes = z.number().int().positive();
const photoForm = z.object({
  mime: z.enum(['image/jpeg', 'image/png']),
  size: bytes.max(24 * 1024 * 1024),
});
const metadata = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200),

  hidden: z.boolean(),
  tags: z.array(z.string().trim().min(1).max(80)).max(24),
  albums: z.array(z.string().regex(/^[\w-]{1,100}$/)).max(24),
});
const videoExtensions = {
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi', 'video/webm': 'webm', 'video/x-m4v': 'm4v',
} as const;
const videoMime = z.enum(Object.keys(videoExtensions) as (keyof typeof videoExtensions)[]);
export const newUpload = z.discriminatedUnion('type', [
  metadata.extend({
    type: z.literal('photo'),
    width: z.number().int().min(1).max(16384),
    height: z.number().int().min(1).max(16384),
    source: photoForm,
  }),
  metadata.extend({
    type: z.literal('video'),
    source: z.object({ mime: videoMime, size: bytes.max(MAX_UPLOAD_BYTES) }),
  }),
]);
export const partRequest = z.object({
  asset: assetName,
  number: z.number().int().min(1).max(10_000),
  checksum: z.string().regex(/^[A-Za-z0-9+/]{21}[AQgw]==$/).optional(),
});
const parts = z.array(z.object({
  partNumber: z.number().int().positive(),
  etag: z.string().regex(/^"?[a-zA-Z0-9_-]{1,128}"?$/),
})).max(600);
export const registration = z.object({
  source: parts,
});
export const processorChoice = z.object({ deviceId: z.uuid().optional() });
type Input = z.infer<typeof newUpload>;
type Registration = z.infer<typeof registration>;
type Job = {
  id: string
  owner: string
  status: 'pending' | 'uploaded' | 'cancelled' | 'registered'
  input: Input
  storage: UploadStorage
  multipart: Partial<Record<AssetName, string>>
  media_id: string | null
  object_url: string | null
};

export class UploadError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

let jobsReady: Promise<unknown> | undefined;
const schema = () => jobsReady ??= withPostgresTransaction(async client => {
  await client.query('SELECT pg_advisory_xact_lock(731642, 3)');
  await client.query(`
    CREATE TABLE IF NOT EXISTS nileframe_desktop_uploads (
      id uuid PRIMARY KEY, owner uuid NOT NULL, status text NOT NULL DEFAULT 'pending',
      input jsonb NOT NULL, storage text NOT NULL, multipart jsonb NOT NULL DEFAULT '{}',
      media_id text, updated_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE nileframe_desktop_uploads ADD COLUMN IF NOT EXISTS object_url text;
    CREATE INDEX IF NOT EXISTS nileframe_upload_owner
      ON nileframe_desktop_uploads(owner,status);
    CREATE INDEX IF NOT EXISTS nileframe_upload_cleanup
      ON nileframe_desktop_uploads(status,updated_at);
  `);
}).catch(error => { jobsReady = undefined; throw error; });

function extensionFor(input: Input) {
  return input.type === 'video' ? videoExtensions[input.source.mime]
    : input.source.mime === 'image/jpeg' ? 'jpg' : 'png';
}

function describeAsset(job: Job): Asset {
  return { key: `desktop/${job.id}/${job.id.replaceAll('-', '')}.${extensionFor(job.input)}`, ...job.input.source };
}

function describeJob(job: Job) {
  const asset = describeAsset(job);
  const count = asset.size > MULTIPART_THRESHOLD ? Math.ceil(asset.size / PART_SIZE) : 1;
  return {
    id: job.id, status: job.status, mediaId: job.media_id,
    ...(job.storage === 'cloudflare-r2' && { partChecksum: 'md5' as const }),
    processing: job.input.type === 'video' && job.status === 'registered',
    assets: [{ name: 'source', bytes: asset.size, partSize: count > 1 ? PART_SIZE : asset.size, parts: count }],
  };
}

function storageForJob(job: Job) {
  const active = desktopUploadStorage();
  if (!active || active !== job.storage) {
    throw new UploadError(409, 'storage_changed', 'The panel storage configuration changed.');
  }
  return active;
}

async function getJob(client: Pick<PoolClient, 'query'>, owner: string, id: string, lock = false) {
  const result = await client.query<Job>(`
    SELECT * FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2${lock ? ' FOR UPDATE' : ''}
  `, [id, owner]);
  if (!result.rows[0]) throw new UploadError(404, 'upload_unknown', 'Upload not found.');
  return result.rows[0];
}

export async function createJob(owner: string, input: Input) {
  const storage = desktopUploadStorage();
  if (!storage) throw new UploadError(409, 'storage_unavailable', 'Desktop upload is unavailable.');
  await schema();
  return withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [owner]);
    const previous = await client.query<{ same: boolean }>(`
      SELECT input=$3::jsonb AS same FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2
    `, [input.id, owner, JSON.stringify(input)]);
    if (previous.rows[0]) {
      if (!previous.rows[0].same) throw new UploadError(409, 'upload_mismatch', 'Start a new job for changed files.');
      return describeJob(await getJob(client, owner, input.id));
    }
    const pending = await client.query<{ count: number }>(`
      SELECT count(*)::int AS count FROM nileframe_desktop_uploads WHERE owner=$1 AND status IN ('pending','uploaded')
    `, [owner]);
    if (pending.rows[0].count >= 24) throw new UploadError(429, 'queue_full', 'Finish or cancel pending uploads first.');
    await client.query(`
      INSERT INTO nileframe_desktop_uploads (id, owner, input, storage)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING
    `, [input.id, owner, JSON.stringify(input), storage]);
    return describeJob(await getJob(client, owner, input.id));
  });
}

export async function readJob(owner: string, id: string) {
  await schema();
  return withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id);
    const details = describeJob(job);
    if (!details.processing || !job.media_id) return details;
    const { rows } = await client.query<{ transcode_status: string | null }>(
      "SELECT transcode_status FROM media WHERE id=$1 AND media_type='video'", [job.media_id],
    );
    return { ...details, processorStatus: rows[0]?.transcode_status ?? null };
  });
}

export async function signPart(owner: string, id: string, { asset: name, number, checksum }: z.infer<typeof partRequest>) {
  await schema();
  const transfer = await withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    if (job.status !== 'pending') throw new UploadError(409, 'upload_closed', 'This upload is closed.');
    const storage = storageForJob(job);
    const asset = describeAsset(job);
    const multipart = asset.size > MULTIPART_THRESHOLD;
    const count = multipart ? Math.ceil(asset.size / PART_SIZE) : 1;
    if (number < 1 || number > count) throw new UploadError(400, 'invalid_part', 'This part is outside the upload.');
    let uploadId = job.multipart[name];
    if (multipart && !uploadId) {
      uploadId = await createMultipart(storage, asset);
      await client.query(`
        UPDATE nileframe_desktop_uploads SET multipart=multipart || jsonb_build_object($2::text,$3::text)
        WHERE id=$1
      `, [job.id, name, uploadId]);
    }
    await client.query('UPDATE nileframe_desktop_uploads SET updated_at=now() WHERE id=$1', [id]);
    const size = multipart ? Math.min(PART_SIZE, asset.size - PART_SIZE * (number - 1)) : asset.size;
    return { storage, asset, uploadId, size };
  });
  const { storage, asset, uploadId, size } = transfer;
  const grant = await grantPart(storage, asset, uploadId ? { uploadId, partNumber: number, size } : undefined, checksum);
  return { ...grant, size };
}

function orderedParts(asset: Asset, provided: CompletedPart[] | undefined) {
  if (asset.size <= MULTIPART_THRESHOLD) return [];
  const count = Math.ceil(asset.size / PART_SIZE);
  const ordered = [...provided ?? []].sort((a,b) => a.partNumber-b.partNumber);
  if (ordered.length !== count || ordered.some((item,index) => item.partNumber !== index+1)) {
    throw new UploadError(409, 'incomplete_parts', 'Complete all parts before registering this upload.');
  }
  return ordered;
}

export async function completeJob(owner: string, id: string, input: Registration) {
  await schema();
  return withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    if (job.status === 'uploaded' || job.status === 'registered') return describeJob(job);
    if (job.status !== 'pending') throw new UploadError(409, 'upload_closed', 'This upload is closed.');
    const asset = describeAsset(job);
    const result = await finalizeAsset(
      storageForJob(job), asset, job.multipart.source, orderedParts(asset, input.source),
    );
    if (result?.size !== asset.size || !result.url) {
      throw new UploadError(409, 'missing_asset', 'Storage has not confirmed the complete file.');
    }
    await client.query(`
      UPDATE nileframe_desktop_uploads SET status='uploaded',object_url=$2,updated_at=now()
      WHERE id=$1
    `, [id, result.url]);
    return describeJob({ ...job, status: 'uploaded', object_url: result.url });
  });
}

export async function registerJob(owner: string, id: string, deviceId?: string) {
  await schema();
  if (deviceId) await ensureProcessorDevices();
  return safelyQuery(() => withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    const processing = job.input.type === 'video';
    if (job.status === 'registered') return { mediaId: job.media_id, processing };
    if (job.status !== 'uploaded' || !job.object_url) {
      throw new UploadError(409, 'upload_not_complete', 'Complete the upload before registration.');
    }
    storageForJob(job);
    const permission = await client.query(`
      SELECT id FROM auth_users WHERE id=$1 AND status='active' AND role IN ('admin','superadmin') FOR SHARE
    `, [owner]);
    if (!permission.rowCount) throw new UploadError(403, 'access_revoked', 'Your panel access changed.');
    const enabled = await client.query(`
      SELECT id FROM nileframe_connector_settings WHERE id AND sync_enabled AND desktop_uploads FOR SHARE
    `);
    if (!enabled.rowCount) throw new UploadError(403, 'upload_unavailable', 'Desktop uploads were paused.');
    const media = job.input;
    const mediaId = await insertMediaWithSql({
      id: generateMediaNanoid(),
      url: job.object_url,
      extension: extensionFor(media),
      mediaType: media.type,
      mediaWidth: media.type === 'photo' ? media.width : undefined,
      mediaHeight: media.type === 'photo' ? media.height : undefined,
      aspectRatio: media.type === 'photo' ? media.width / media.height : 16 / 9,
      title: media.title,
      tags: [...new Set(media.tags)],
      hidden: media.hidden,
      transcodeStatus: processing ? 'pending' : undefined,
      takenAt: generateLocalPostgresString(),
      takenAtNaive: generateLocalNaivePostgresString(),
    }, sqlInTransaction(client));
    if (!mediaId) throw new Error('Media registration did not return an ID');
    if (processing && deviceId && !await assignProcessor(client, owner, mediaId, deviceId)) {
      throw new UploadError(409, 'processor_offline', 'The selected local processor is no longer available.');
    }
    if (media.albums.length) await client.query(`
      INSERT INTO album_media (album_id,media_id)
      SELECT id,$1 FROM albums WHERE id::text=ANY($2::text[]) ON CONFLICT DO NOTHING
    `, [mediaId, media.albums]);
    await client.query(`
      UPDATE nileframe_desktop_uploads SET status='registered',media_id=$2,updated_at=now()
      WHERE id=$1
    `, [id, mediaId]);
    return { mediaId, processing };
  }), 'registerDesktopUpload');
}

export async function cancelJob(owner: string, id: string) {
  await schema();
  return withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    if (job.status === 'registered') throw new UploadError(409, 'already_registered', 'This upload has been registered.');
    if (job.status === 'pending' || job.status === 'uploaded') await client.query(`
      UPDATE nileframe_desktop_uploads SET status='cancelled',updated_at=now() WHERE id=$1
    `, [id]);
  });
}

export async function cleanExpiredUploads() {
  const storage = desktopUploadStorage();
  if (!storage) return;
  await schema();
  await query(`
    UPDATE nileframe_desktop_uploads SET status='cancelled',updated_at=now()
    WHERE status IN ('pending','uploaded') AND updated_at < now()-interval '7 days'
  `);
  // Wait longer than storage grants remain valid before deleting any staged object.
  await withPostgresTransaction(async client => {
    const { rows } = await client.query<Job>(`
      SELECT * FROM nileframe_desktop_uploads
      WHERE storage=$1 AND status='cancelled' AND updated_at < now()-interval '1 day'
      ORDER BY updated_at LIMIT 10 FOR UPDATE SKIP LOCKED
    `, [storage]);
    for (const job of rows) {

      await removeAsset(storage, describeAsset(job), job.multipart.source);
      await client.query('DELETE FROM nileframe_desktop_uploads WHERE id=$1', [job.id]);
    }
  });
}

export function scheduleUploadCleanup() {
  const runtime = globalThis as typeof globalThis & { nileframeUploadsCleanup?: boolean };
  if (runtime.nileframeUploadsCleanup || !desktopUploadStorage()) return;
  runtime.nileframeUploadsCleanup = true;
  async function run() {
    try { await cleanExpiredUploads(); }
    catch { console.warn('Desktop upload cleanup will retry.'); }
    finally { setTimeout(run, 6 * 60 * 60 * 1000).unref(); }
  }
  setTimeout(run, 20 * 60 * 1000).unref();
}
