import 'server-only';

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { processorDeviceSchema } from '../../workers/backend-orchestrator/src/device-schema.mjs';

const digest = (credential: string) => createHash('sha256').update(credential).digest('hex');
let ready: Promise<unknown> | undefined;

export function ensureProcessorDevices() {
  return ready ??= withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(731642, 5)');
    await client.query(processorDeviceSchema);
  }).catch(error => { ready = undefined; throw error; });
}

export async function registerProcessorDevice(owner: string, name: string) {
  await ensureProcessorDevices();
  const id = randomUUID();
  const credential = randomBytes(32).toString('base64url');
  const result = await withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), 5)', [owner]);
    const active = await client.query<{ count: number }>(`
      SELECT count(*)::int AS count FROM nileframe_processor_devices
      WHERE owner=$1 AND revoked_at IS NULL AND expires_at>now() AND touched_at>now()-interval '2 minutes'
    `, [owner]);
    if (active.rows[0].count >= 5) return false;
    await client.query(`
      INSERT INTO nileframe_processor_devices (id, owner, credential_hash, name, expires_at)
      VALUES ($1,$2,$3,$4,now()+interval '8 hours')
    `, [id, owner, digest(credential), name]);
    return true;
  });
  return result ? { id, credential } : null;
}

export async function revokeProcessorDevice(owner: string, id: string) {
  await ensureProcessorDevices();
  await query(`
    UPDATE nileframe_processor_devices SET revoked_at=now() WHERE id=$1 AND owner=$2 AND revoked_at IS NULL
  `, [id, owner]);
}

export async function authenticateProcessorDevice(credential: string) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(credential)) return null;
  await ensureProcessorDevices();
  const { rows } = await query<{ id: string; owner: string }>(`
    UPDATE nileframe_processor_devices d SET touched_at=now()
    FROM auth_users u, nileframe_connector_settings s
    WHERE d.owner=u.id AND s.id AND s.sync_enabled AND s.desktop_uploads
      AND u.status='active' AND u.role IN ('admin','superadmin')
      AND d.credential_hash=$1 AND d.expires_at>now() AND d.revoked_at IS NULL
    RETURNING d.id, d.owner
  `, [digest(credential)]);
  return rows[0] ?? null;
}

export async function processorCanUpdate(deviceId: string, mediaId: string) {
  if (!/^[a-zA-Z0-9-]{1,128}$/.test(mediaId)) return;
  const result = await query<{ url: string }>(`
    SELECT m.url FROM nileframe_processor_assignments a
    JOIN media m ON m.id=a.media_id
    WHERE a.device_id=$1 AND a.media_id=$2 AND m.transcode_status='processing'
  `, [deviceId, mediaId]);
  return result.rows[0];
}

export async function assignProcessor(client: PoolClient, owner: string, mediaId: string, deviceId: string) {
  // The device must have been enrolled by the same active administrator.
  const result = await client.query(`
    INSERT INTO nileframe_processor_assignments (media_id, device_id)
    SELECT $1,id FROM nileframe_processor_devices
    WHERE owner=$2 AND id=$3 AND expires_at>now() AND revoked_at IS NULL
      AND touched_at>now()-interval '2 minutes'
    ON CONFLICT (media_id) DO NOTHING
  `, [mediaId, owner, deviceId]);
  return result.rowCount === 1;
}
