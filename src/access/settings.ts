import type { PoolClient } from 'pg';
import { query, withPostgresTransaction } from '@/platforms/postgres';

let initialized: Promise<unknown> | undefined;

export function ensureConnectorSettingsTable() {
  return initialized ??= withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(731642, 4)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS nileframe_connector_settings (
        id boolean PRIMARY KEY DEFAULT true CHECK (id),
        sync_enabled boolean NOT NULL DEFAULT true,
        desktop_uploads boolean NOT NULL DEFAULT true
      )
    `);
    await client.query(`
      INSERT INTO nileframe_connector_settings (id,desktop_uploads)
      VALUES (true,$1) ON CONFLICT (id) DO NOTHING
    `, [true]);
    // Older connectors can share this schema; PC preferences now live locally.
    await client.query('UPDATE nileframe_connector_settings SET desktop_uploads=true WHERE NOT desktop_uploads');
  }).catch(error => {
    initialized = undefined;
    throw error;
  });
}

export async function getConnectorSettings(client?: Pick<PoolClient, 'query'>) {
  await ensureConnectorSettingsTable();
  const statement = 'SELECT sync_enabled, desktop_uploads FROM nileframe_connector_settings WHERE id';
  type Settings = { sync_enabled: boolean; desktop_uploads: boolean };
  const { rows } = client ? await client.query<Settings>(statement) : await query<Settings>(statement);
  return {
    syncEnabled: rows[0]?.sync_enabled ?? true,
    desktopUploads: true,
  };
}

export async function saveConnectorSettings(syncEnabled: boolean) {
  await ensureConnectorSettingsTable();
  await query(`
    INSERT INTO nileframe_connector_settings (id,sync_enabled,desktop_uploads)
    VALUES (true,$1,$2) ON CONFLICT (id) DO UPDATE
    SET sync_enabled=EXCLUDED.sync_enabled,desktop_uploads=EXCLUDED.desktop_uploads
  `, [syncEnabled, true]);
}
