import { z } from 'zod';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { ensureUploadActivitySources } from '@/admin/processing/server';
import { ensureUploadJobs } from './jobs';
import type { UploadActivity, UploadActivityReport } from './activity-types';
import { CURRENT_STORAGE } from '@/app/config';
import { baseUrlForStorage } from '@/platforms/storage';
import { isUploadActivityKey, isUploadActivityUrl } from './activity-url';

export const activityReport = z.object({
  entries: z.array(z.object({
    id: z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/),
    source: z.enum(['browser', 'desktop']),
    name: z.string().min(1).max(255).regex(/^[^/\\\x00-\x1f]+$/),
    status: z.enum(['Queued', 'Preparing', 'Transferring', 'Registering', 'Uploaded', 'Paused', 'Cancelled', 'Awaiting registration', 'Published', 'Sent to video processor']),
    progress: z.number().finite().min(0).max(100),
    bytes: z.number().int().nonnegative().max(8 * 1024 ** 4),
    createdAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    updatedAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    url: z.string().max(4096).refine(isUploadActivityUrl).optional(),
  })).max(100),
});

let ready: Promise<unknown> | undefined;
async function schema() {
  return ready ??= (async () => {
    await ensureUploadJobs();
    await ensureUploadActivitySources();
    await withPostgresTransaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(731642, 9)');
      await client.query(`
        CREATE TABLE IF NOT EXISTS upload_activity (
          owner uuid NOT NULL, source text NOT NULL, id text NOT NULL,
          name text NOT NULL, status text NOT NULL, progress real NOT NULL,
          bytes bigint NOT NULL, url text, version bigint NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(), seen_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY(owner,source,id)
        );
        ALTER TABLE upload_activity ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;
        CREATE INDEX IF NOT EXISTS upload_activity_owner_recent ON upload_activity(owner,created_at DESC);
        CREATE INDEX IF NOT EXISTS worker_registration_activity_source ON worker_registration_status(source_url);
        CREATE INDEX IF NOT EXISTS registered_upload_activity_source ON registered_upload_file_map(source_url);
        CREATE INDEX IF NOT EXISTS registered_upload_activity_stored ON registered_upload_file_map(stored_url);
        ALTER TABLE upload_activity ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON upload_activity FROM PUBLIC;
        DO $security$ BEGIN
          IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON upload_activity FROM anon; END IF;
          IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON upload_activity FROM authenticated; END IF;
        END $security$;
      `);
    });
  })().catch(error => { ready = undefined; throw error; });
}

export async function reportUploadActivity(owner: string, entries: UploadActivityReport[], desktop: boolean) {
  await schema();
  await withPostgresTransaction(async client => {
    for (const item of entries) {
      const storageBase = item.url && isUploadActivityKey(item.url) ? baseUrlForStorage(CURRENT_STORAGE) : undefined;
      const url = storageBase ? storageBase.replace(/\/$/, '') + item.url : item.url;
      // Native reports only annotate real jobs owned by this panel account.
      if (item.source === 'desktop') {
        if (!desktop || !/^[0-9a-f-]{36}$/i.test(item.id)) continue;
        const job = await client.query('SELECT id FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2', [item.id, owner]);
        if (!job.rowCount) continue;
      }
      await client.query(`
        INSERT INTO upload_activity(owner,source,id,name,status,progress,bytes,url,version,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,to_timestamp($10/1000.0))
        ON CONFLICT(owner,source,id) DO UPDATE SET
          name=EXCLUDED.name,status=EXCLUDED.status,progress=EXCLUDED.progress,bytes=EXCLUDED.bytes,
          url=COALESCE(EXCLUDED.url,upload_activity.url),version=EXCLUDED.version,seen_at=now()
        WHERE EXCLUDED.version>=upload_activity.version
      `, [owner, item.source, item.id, item.name, item.status, item.progress, item.bytes, url ?? null,
        Math.min(item.updatedAt, Date.now() + 300_000), Math.min(item.createdAt || Date.now(), Date.now())]);
    }
    await client.query("DELETE FROM upload_activity WHERE owner=$1 AND seen_at<now()-interval '30 days'", [owner]);
  });
}

type Row = { id: string; source: 'browser' | 'desktop'; name: string; status: string; progress: number; bytes: string; url: string | null;
  created_at: Date; seen_at: Date; media_id: string | null; processor_status: string | null; error: string | null };

export async function listUploadActivity(owner: string): Promise<UploadActivity[]> {
  await schema();
  const { rows } = await query<Row>(`
    WITH entries AS (
      SELECT a.id,a.source,a.name,a.status,a.progress,a.bytes,a.created_at,a.seen_at,a.url,NULL::text AS media_id
      FROM upload_activity a WHERE a.owner=$1 AND a.source='browser' AND NOT a.hidden AND a.seen_at>now()-interval '30 days'
      UNION ALL
      SELECT j.id::text,'desktop',COALESCE(j.input->>'originalName',j.input->>'title','Upload'),
        CASE j.status WHEN 'registered' THEN 'Published' WHEN 'uploaded' THEN 'Awaiting registration'
          WHEN 'cancelled' THEN 'Cancelled' ELSE COALESCE(a.status,'Transferring') END,
        CASE WHEN j.status IN ('registered','uploaded') THEN 100 ELSE COALESCE(a.progress,0) END,
        COALESCE((j.input->'source'->>'size')::bigint,0),COALESCE(a.created_at,j.updated_at),
        GREATEST(j.updated_at,a.seen_at),j.object_url,j.media_id
      FROM nileframe_desktop_uploads j
      LEFT JOIN upload_activity a ON a.owner=j.owner AND a.source='desktop' AND a.id=j.id::text
      WHERE j.owner=$1 AND NOT COALESCE(a.hidden,false) AND j.updated_at>now()-interval '30 days'
    )
    SELECT e.*,m.id AS media_id,m.transcode_status AS processor_status,
      CASE WHEN COALESCE(e.media_id,f.media_id,w.media_id) IS NOT NULL AND m.id IS NULL THEN 'Registered media was removed'
        WHEN w.status='error' AND m.id IS NULL THEN w.error_message END AS error,
      w.status AS worker_status
    FROM (SELECT * FROM entries ORDER BY created_at DESC LIMIT 300) e
    LEFT JOIN LATERAL (
      SELECT s.media_id,s.status,s.error_message FROM worker_registration_status s
      WHERE e.source='browser' AND (s.url=e.url OR s.source_url=e.url)
      ORDER BY s.updated_at DESC LIMIT 1
    ) w ON true
    LEFT JOIN LATERAL (
      SELECT f.media_id FROM registered_upload_file_map f
      WHERE e.source='browser' AND (f.source_url=e.url OR f.stored_url=e.url)
      ORDER BY f.updated_at DESC LIMIT 1
    ) f ON true
    LEFT JOIN LATERAL (
      SELECT media.id,media.transcode_status FROM media
      WHERE media.id=COALESCE(e.media_id,f.media_id,w.media_id) OR (e.source='browser' AND media.url=e.url)
      ORDER BY (media.id=COALESCE(e.media_id,f.media_id,w.media_id)) DESC NULLS LAST LIMIT 1
    ) m ON true
    ORDER BY e.created_at DESC LIMIT 300
  `, [owner]);
  return rows.map(row => ({
    id: row.id, source: row.source, name: row.name,
    status: row.media_id ? 'Published' : row.error ? 'Paused' :
      ['Queued','Preparing','Transferring'].includes(row.status) && Date.now()-new Date(row.seen_at).getTime()>120_000
        ? 'Waiting for original device' : row.status === 'Uploaded' && row.url ? 'Registering' : row.status,
    progress: row.media_id ? 100 : Number(row.progress), bytes: Number(row.bytes),
    createdAt: new Date(row.created_at).getTime(), updatedAt: new Date(row.seen_at).getTime(),
    mediaId: row.media_id ?? undefined, processorStatus: row.processor_status ?? undefined, error: row.error ?? undefined,
  }));
}

export const activityDismissal = z.object({ entries: z.array(z.object({ id: z.string().min(1).max(100), source: z.enum(['browser','desktop']) })).max(100) });
export async function dismissUploadActivity(owner: string, entries: { id: string; source: string }[]) {
  await schema();
  // Hiding activity never cancels a transfer, deletes a file or changes registration.
  for (const item of entries) await query(`
    INSERT INTO upload_activity(owner,source,id,name,status,progress,bytes,version,hidden)
    VALUES($1,$2,$3,'Upload','Cancelled',0,0,0,true)
    ON CONFLICT(owner,source,id) DO UPDATE SET hidden=true
  `, [owner,item.source,item.id]);
}
