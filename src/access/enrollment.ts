import 'server-only';

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { getAccessBootstrapConfig, getEnvironmentAccessConfig, type AccessConfig } from './config';
import { getConnectorSettings } from './settings';

function encryptionKey() {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('Set the panel authentication secret before connecting the dashboard.');
  return Buffer.from(hkdfSync('sha256', secret, 'nileframe-local', 'connector-v1', 32));
}

export function sealAccessData(value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const content = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), content]).toString('base64url');
}

export function unsealAccessData<T>(value: string): T {
  const data = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString()) as T;
}

let ready: Promise<unknown> | undefined;

function schema() {
  return ready ??= withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(731642, 6)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS nileframe_connector_enrollment (
        id boolean PRIMARY KEY DEFAULT true CHECK (id),
        dashboard_origin text NOT NULL,
        panel_origin text NOT NULL,
        installation_id uuid NOT NULL,
        encrypted_key text NOT NULL
      );
      CREATE TABLE IF NOT EXISTS nileframe_enrollment_proofs (
        hash text PRIMARY KEY, owner uuid NOT NULL, proof text NOT NULL, expires_at timestamptz NOT NULL
      )
    `);
  }).catch(error => { ready = undefined; throw error; });
}

export async function getAccessConfig(): Promise<AccessConfig | null> {
  return readAccessConnector(false);
}

export async function getAccessConnectorForEnrollment(): Promise<AccessConfig | null> {
  return readAccessConnector(true);
}

async function readAccessConnector(allowPreviousOrigin: boolean): Promise<AccessConfig | null> {
  const config = getAccessBootstrapConfig();
  if (!config) return null;
  await schema();
  const result = await query<{ installation_id: string; panel_origin: string; encrypted_key: string }>(`
    SELECT installation_id, panel_origin, encrypted_key FROM nileframe_connector_enrollment
    WHERE id AND dashboard_origin=$1
  `, [config.dashboard]);
  const row = result.rows[0];
  if (!row) return getEnvironmentAccessConfig();
  if (!allowPreviousOrigin && row.panel_origin !== config.panel) return null;
  try {
    const credential = unsealAccessData<string>(row.encrypted_key);
    return { ...config, panel: row.panel_origin, installationId: row.installation_id, credential };
  } catch {
    if (allowPreviousOrigin) {
      const manual = getEnvironmentAccessConfig();
      if (manual?.installationId === row.installation_id) return manual;
      throw new Error('Restore this installation’s connector credential before reconnecting.');
    }
    return null;
  }
}

export async function installAccessConnector(config: AccessConfig, enableUploads: boolean) {
  await schema();
  await getConnectorSettings();
  await withPostgresTransaction(async client => {
    await client.query(`
      INSERT INTO nileframe_connector_enrollment (id,dashboard_origin,panel_origin,installation_id,encrypted_key)
      VALUES (true,$1,$2,$3,$4)
      ON CONFLICT (id) DO UPDATE SET dashboard_origin=EXCLUDED.dashboard_origin,
        panel_origin=EXCLUDED.panel_origin,installation_id=EXCLUDED.installation_id,
        encrypted_key=EXCLUDED.encrypted_key
    `, [config.dashboard, config.panel, config.installationId, sealAccessData(config.credential)]);
    await client.query(`
      UPDATE nileframe_connector_settings SET sync_enabled=true,desktop_uploads=$1 WHERE id
    `, [enableUploads]);
  });
}

const digest = (input: string) => createHash('sha256').update(input).digest('hex');

export async function issueOriginProof(owner: string) {
  await schema();
  const proofId = randomBytes(32).toString('base64url');
  const proof = randomBytes(32).toString('base64url');
  await query('DELETE FROM nileframe_enrollment_proofs WHERE expires_at <= now()');
  await query(`
    INSERT INTO nileframe_enrollment_proofs (hash,owner,proof,expires_at)
    VALUES ($1,$2,$3,now()+interval '90 seconds')
  `, [digest(proofId), owner, proof]);
  return { proofId, proofHash: digest(proof) };
}

export async function readOriginProof(proofId: string) {
  await schema();
  const result = await query<{ proof: string }>(`
    DELETE FROM nileframe_enrollment_proofs p USING auth_users u
    WHERE p.hash=$1 AND p.expires_at>now() AND u.id=p.owner
      AND u.status='active' AND u.role IN ('admin', 'superadmin')
    RETURNING p.proof
  `, [digest(proofId)]);
  return result.rows[0]?.proof;
}
