import 'server-only';

import { query, withPostgresTransaction } from '@/platforms/postgres';
import {
  PROCESSING_SETTINGS_DEFAULTS,
  ProcessingSettings,
  parseProcessingSettings,
} from './settings-schema';

const PROCESSING_CONFIGURATION_SCHEMA = `
  CREATE TABLE IF NOT EXISTS processing_configuration (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  );
  ALTER TABLE processing_configuration ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON processing_configuration FROM PUBLIC;
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
      REVOKE ALL ON processing_configuration FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
      REVOKE ALL ON processing_configuration FROM authenticated;
    END IF;
  END $$;
`;
let tableReady: Promise<unknown> | undefined;
export const ensureProcessingSettingsTable = () => tableReady ??= withPostgresTransaction(async client => {
  await client.query('SELECT pg_advisory_xact_lock(731642,22)');
  await client.query(PROCESSING_CONFIGURATION_SCHEMA);
})
  .catch(error => {
    if (['42P07', '23505'].includes(error?.code)) { return query(PROCESSING_CONFIGURATION_SCHEMA); }
    throw error;
  }).catch(error => { tableReady = undefined; throw error; });

export const getProcessingSettings = async (): Promise<ProcessingSettings> => {
  await ensureProcessingSettingsTable();
  const { rows } = await query<{ key: string, value: string }>(`
    SELECT key, value FROM processing_configuration
  `);
  return parseProcessingSettings(Object.fromEntries(
    rows.map(({ key, value }) => [key, value]),
  ) as Partial<Record<keyof ProcessingSettings, string>>);
};

export const saveProcessingSettings = async (settings: ProcessingSettings, execute: typeof query = query) => {
  if (execute === query) { await ensureProcessingSettingsTable(); }
  for (const [key, value] of Object.entries(settings)) { await execute(`
    INSERT INTO processing_configuration (key, value, updated_at)
    VALUES ($1, $2, now())
    ON CONFLICT (key) DO UPDATE SET
      value=EXCLUDED.value,
      updated_at=now()
  `, [key, String(value)]); }
};

export const getProcessingSettingsSafe = () => getProcessingSettings()
  .catch(() => ({ ...PROCESSING_SETTINGS_DEFAULTS }));
