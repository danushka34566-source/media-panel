import { getGroupCatalog } from '@/groups/server';
import { parseGroupAssignments } from '@/groups';
import { z } from 'zod';
import { UNIQUE_MEDIA_NAMES } from '@/app/config';
import { generateStorageId, sanitizeStorageFileNameBase } from '@/platforms/storage';
import { parameterize } from '@/utility/string';
import { detailList, uploadDetails, type UploadDetails, type detailsUpdate } from './details';
import type { PoolClient } from 'pg';
import { query, sqlInTransaction, withPostgresTransaction } from '@/platforms/postgres';
import { safelyQuery } from '@/db/query';
import { insertMediaWithSql } from '@/media/query';
import { mediaReferenceCodesEnabled } from '@/media/reference-code-configuration';
import {
  MEDIA_REFERENCE_CODE_CONFLICT, MediaReferenceCodeError,
  normalizeMediaReferenceCode,
} from '@/media/reference-code';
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
  originalName: z.string().min(1).max(255).regex(/^[^/\\\x00-\x1f]+$/).optional(),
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
  object_key: string | null
  details: UploadDetails | null
  details_closed: boolean
  details_revision: number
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
    ALTER TABLE nileframe_desktop_uploads ADD COLUMN IF NOT EXISTS object_key text;
    ALTER TABLE nileframe_desktop_uploads ADD COLUMN IF NOT EXISTS details jsonb;
    ALTER TABLE nileframe_desktop_uploads ADD COLUMN IF NOT EXISTS details_closed boolean NOT NULL DEFAULT false;
    ALTER TABLE nileframe_desktop_uploads ADD COLUMN IF NOT EXISTS details_revision integer NOT NULL DEFAULT 0;
    CREATE UNIQUE INDEX IF NOT EXISTS nileframe_upload_object ON nileframe_desktop_uploads(storage,object_key) WHERE object_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS nileframe_upload_owner
      ON nileframe_desktop_uploads(owner,status);
    CREATE INDEX IF NOT EXISTS nileframe_upload_cleanup
      ON nileframe_desktop_uploads(status,updated_at);
  `);
}).catch(error => { jobsReady = undefined; throw error; });

export const ensureUploadJobs = schema;

function extensionFor(input: Input) {
  return input.type === 'video' ? videoExtensions[input.source.mime]
    : input.source.mime === 'image/jpeg' ? 'jpg' : 'png';
}

function describeAsset(job: Job): Asset {
  return { key: job.object_key ?? `desktop/${job.id}/${job.id.replaceAll('-', '')}.${extensionFor(job.input)}`, ...job.input.source };
}

function describeJob(job: Job) {
  const asset = describeAsset(job);
  const count = asset.size > MULTIPART_THRESHOLD ? Math.ceil(asset.size / PART_SIZE) : 1;
  return {
    id: job.id, status: job.status, mediaId: job.media_id,
    type: job.input.type, details: job.details, revision: job.details_revision, detailsClosed: job.details_closed,
    defaults: { title: job.input.title, tags: job.input.tags, hidden: job.input.hidden, albums: job.input.albums },
    ...(job.storage === 'cloudflare-r2' && { partChecksum: 'md5' as const }),
    processing: job.input.type === 'video' && job.status === 'registered',
    assets: [{ name: 'source', bytes: asset.size, partSize: count > 1 ? PART_SIZE : asset.size, parts: count }],
  };
}

async function storageForJob(job: Job) {
  const active = await desktopUploadStorage();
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
  const storage = await desktopUploadStorage();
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
      INSERT INTO nileframe_desktop_uploads (id, owner, input, storage, object_key)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING
    `, [input.id, owner, JSON.stringify(input), storage,
      `desktop/${input.id}/${sanitizeStorageFileNameBase(input.originalName ? input.originalName.replace(/\.[^.]*$/, '') : input.title, 'upload', { preserveCase: true })}${UNIQUE_MEDIA_NAMES ? '-' + generateStorageId() : ''}.${extensionFor(input)}`]);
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
      'SELECT transcode_status FROM media WHERE id=$1 AND media_type=\'video\'', [job.media_id],
    );
    return { ...details, processorStatus: rows[0]?.transcode_status ?? null };
  });
}

export type UploadMutationGuard = (client: PoolClient) => Promise<void>;

export async function signPart(owner: string, id: string, { asset: name, number, checksum }: z.infer<typeof partRequest>, guard?: UploadMutationGuard) {
  await schema();
  const transfer = await withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    await guard?.(client);
    if (job.status !== 'pending') throw new UploadError(409, 'upload_closed', 'This upload is closed.');
    const storage = await storageForJob(job);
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

export async function completeJob(owner: string, id: string, input: Registration, guard?: UploadMutationGuard) {
  await schema();
  return withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    await guard?.(client);
    if (job.status === 'uploaded' || job.status === 'registered') return describeJob(job);
    if (job.status !== 'pending') throw new UploadError(409, 'upload_closed', 'This upload is closed.');
    const asset = describeAsset(job);
    const result = await finalizeAsset(
      await storageForJob(job), asset, job.multipart.source, orderedParts(asset, input.source),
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

export async function registerJob(owner: string, id: string, deviceId?: string, guard?: UploadMutationGuard) {
  await schema();
  if (deviceId) await ensureProcessorDevices();
  return safelyQuery(() => withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    await guard?.(client);
    const processing = job.input.type === 'video';
    if (job.status === 'registered') return { mediaId: job.media_id, processing };
    if (job.status !== 'uploaded' || !job.object_url) {
      throw new UploadError(409, 'upload_not_complete', 'Complete the upload before registration.');
    }
    await storageForJob(job);
    const permission = await client.query(`
      SELECT id FROM auth_users WHERE id=$1 AND status='active' AND role IN ('admin','superadmin') FOR SHARE
    `, [owner]);
    if (!permission.rowCount) throw new UploadError(403, 'access_revoked', 'Your panel access changed.');
    const enabled = await client.query(`
      SELECT id FROM nileframe_connector_settings WHERE id AND sync_enabled FOR SHARE
    `);
    if (!enabled.rowCount) throw new UploadError(403, 'upload_unavailable', 'Desktop uploads were paused.');
    // A job directory plus a preserved filename can exceed older URL columns.
    // Widen only when needed, before publication; keep lock waits bounded.
    if (job.object_url.length > 255) await client.query(`
      DO $migration$ BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema=current_schema() AND table_name='media'
            AND column_name='url' AND data_type='character varying'
        ) THEN
          PERFORM set_config('lock_timeout','3s',true);
          ALTER TABLE media ALTER COLUMN url TYPE text;
        END IF;
      END $migration$;
    `);
    const media = job.input;
    const editorial = job.details ? editorialValues(job.details) : {};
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
      ...editorial,
    }, sqlInTransaction(client));
    if (!mediaId) throw new Error('Media registration did not return an ID');
    if (processing && deviceId && !await assignProcessor(client, owner, mediaId, deviceId)) {
      throw new UploadError(409, 'processor_offline', 'The selected local processor is no longer available.');
    }
    if (job.details) await replaceAlbums(client, mediaId, job.details.albums);
    else if (media.albums.length) await client.query(`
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

function editorialValues(details: UploadDetails) {
  return {
    customGroups: parseGroupAssignments(details.customGroups),
    title: details.title, caption: details.caption, semanticDescription: details.semanticDescription,
    referenceCode: details.referenceCode === undefined
      ? undefined : normalizeMediaReferenceCode(details.referenceCode) ?? null,
    tags: [...new Set([...detailList(details.tags).filter(tag => tag !== 'favs'), ...(details.favorite === 'true' ? ['favs'] : [])])],
    categories: detailList(details.categories), studio: details.studio || undefined,
    performers: detailList(details.performers), contentType: detailList(details.contentType),
    hidden: details.hidden === 'true', excludeFromFeeds: details.excludeFromFeeds === 'true',
    posterUrl: details.posterUrl || undefined, previewUrl: details.previewUrl || undefined,
  };
}

async function replaceAlbums(client: PoolClient, mediaId: string, titles: string) {
  await client.query('DELETE FROM album_media WHERE media_id=$1', [mediaId]);
  // Deterministic order prevents deadlocks between simultaneous multi-file edits.
  for (const title of detailList(titles).sort()) {
    const slug = parameterize(title);
    if (!slug) throw new UploadError(400, 'invalid_album', 'Choose an album name containing letters or numbers.');
    const { rows } = await client.query<{ id: string }>(`
      INSERT INTO albums(title,slug) VALUES ($1,$2)
      ON CONFLICT (slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id
    `, [title, slug]);
    await client.query('INSERT INTO album_media(album_id,media_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [rows[0].id,mediaId]);
  }
}

export async function updateJobDetails(owner: string, id: string, update: z.infer<typeof detailsUpdate>) {
  await schema();
  const referenceCodesEnabled = await mediaReferenceCodesEnabled();
  return safelyQuery(() => withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    if (job.status === 'cancelled') throw new UploadError(409, 'upload_closed', 'This upload was cancelled.');
    if (job.details_closed) throw new UploadError(409, 'editor_opened', 'Continue editing on the media edit page.');
    const codeWasProvided = referenceCodesEnabled && update.details.referenceCode !== undefined;
    const details = uploadDetails.parse({
      ...update.details,
      ...!referenceCodesEnabled && { referenceCode: undefined },
      ...!codeWasProvided && job.details?.referenceCode !== undefined
        && { referenceCode: job.details.referenceCode },
    });
    const customGroups = parseGroupAssignments(details.customGroups);
    if (Object.keys(customGroups).length) {
      const previous = parseGroupAssignments(job.details?.customGroups ?? '{}');
      const catalog = await getGroupCatalog();
      for (const [id, values] of Object.entries(customGroups)) {
        const group = catalog.groups.find(group => group.id === id && group.source === 'custom' && group.enabled && !group.removed &&
          (group.scope === 'both' || group.scope === job.input.type));
        if (!group && JSON.stringify(previous[id] ?? []) !== JSON.stringify(values)) {
          throw new UploadError(409, 'group_unavailable', 'A group is no longer available. Reload the editor.');
        }
      }
    }
    if (job.details_revision !== update.revision) {
      // A lost response may safely be retried without overwriting a newer edit.
      if (job.details && JSON.stringify(uploadDetails.parse(job.details)) === JSON.stringify(details)) return describeJob(job);
      throw new UploadError(409, 'details_changed', 'Details changed in another editor. Reload before editing again.');
    }
    const enabled = await client.query('SELECT id FROM nileframe_connector_settings WHERE id AND sync_enabled FOR SHARE');
    if (!enabled.rowCount) throw new UploadError(403, 'upload_unavailable', 'Desktop uploads were paused.');
    const permission = await client.query('SELECT id FROM auth_users WHERE id=$1 AND status=\'active\' AND role IN (\'admin\',\'superadmin\') FOR SHARE', [owner]);
    if (!permission.rowCount) throw new UploadError(403, 'access_revoked', 'Your panel access changed.');
    // Registration holds the same row lock: edits immediately before or after it are retained.
    const code = normalizeMediaReferenceCode(details.referenceCode);
    if (codeWasProvided && code && code !== job.details?.referenceCode) {
      const conflict = await client.query(`
        SELECT id FROM media WHERE lower(btrim(reference_code))=lower($1)
          AND ($2::text IS NULL OR id<>$2) LIMIT 1
      `, [code, job.media_id ?? null]);
      if (conflict.rowCount) {
        throw new MediaReferenceCodeError(MEDIA_REFERENCE_CODE_CONFLICT);
      }
    }
    if (job.media_id) {
      const values = editorialValues(details);
      const result = await client.query(`
        UPDATE media SET custom_groups=CASE WHEN $17::boolean THEN $16::jsonb ELSE custom_groups END,
          title=$2,caption=$3,semantic_description=$4,tags=$5,categories=$6,
          studio=$7,performers=$8,content_type=$9,hidden=$10,exclude_from_feeds=$11,
          reference_code=CASE WHEN $19::boolean THEN $18 ELSE reference_code END,
          poster_url=CASE WHEN $14::boolean THEN $12 ELSE poster_url END,
          preview_url=CASE WHEN $15::boolean THEN $13 ELSE preview_url END,updated_at=now() WHERE id=$1
      `, [job.media_id,values.title,values.caption,values.semanticDescription,values.tags,values.categories,
        values.studio ?? null,values.performers,values.contentType,values.hidden,values.excludeFromFeeds,
        values.posterUrl ?? null,values.previewUrl ?? null,
        details.posterUrl !== (job.details?.posterUrl ?? ''), details.previewUrl !== (job.details?.previewUrl ?? ''),
        JSON.stringify(values.customGroups), details.customGroups !== (job.details?.customGroups ?? '{}'),
        values.referenceCode ?? null, codeWasProvided]);
      if (!result.rowCount) throw new UploadError(410, 'media_removed', 'This media was removed.');
      await replaceAlbums(client, job.media_id, details.albums);
    }
    await client.query('UPDATE nileframe_desktop_uploads SET details=$2,details_revision=details_revision+1,updated_at=now() WHERE id=$1', [id,JSON.stringify(details)]);
    return describeJob({ ...job, details, details_revision: job.details_revision + 1 });
  }), 'updateDesktopUploadDetails');
}

// Seal the draft before the regular editor takes over; stale autosaves cannot replace later edits.
export async function openJobEditor(owner: string, id: string, revision: number) {
  await schema();
  return withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    if (job.status !== 'registered' || !job.media_id) throw new UploadError(409, 'upload_not_registered', 'Wait for registration to finish.');
    if (job.details_revision !== revision) throw new UploadError(409, 'details_changed', 'Save the latest details first.');
    await client.query('UPDATE nileframe_desktop_uploads SET details_closed=true WHERE id=$1', [id]);
    return { path: `/admin/media/${job.media_id}/edit` };
  });
}

export async function cancelJob(owner: string, id: string, guard?: UploadMutationGuard) {
  await schema();
  return withPostgresTransaction(async client => {
    const job = await getJob(client, owner, id, true);
    await guard?.(client);
    if (job.status === 'registered') throw new UploadError(409, 'already_registered', 'This upload has been registered.');
    if (job.status === 'pending' || job.status === 'uploaded') await client.query(`
      UPDATE nileframe_desktop_uploads SET status='cancelled',updated_at=now() WHERE id=$1
    `, [id]);
  });
}

export async function cleanExpiredUploads() {
  const storage = await desktopUploadStorage();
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

export async function scheduleUploadCleanup() {
  const runtime = globalThis as typeof globalThis & { nileframeUploadsCleanup?: boolean };
  if (runtime.nileframeUploadsCleanup || !await desktopUploadStorage()) return;
  runtime.nileframeUploadsCleanup = true;
  async function run() {
    try { await cleanExpiredUploads(); }
    catch { console.warn('Desktop upload cleanup will retry.'); }
    finally { setTimeout(run, 6 * 60 * 60 * 1000).unref(); }
  }
  setTimeout(run, 20 * 60 * 1000).unref();
}
