import { withPostgresTransaction } from '@/platforms/postgres';
let ready:Promise<unknown>|undefined;
export function ensureProjects(){return ready??=withPostgresTransaction(async client=>{
  await client.query('SELECT pg_advisory_xact_lock(731642,12)');
  await client.query(`
    CREATE TABLE IF NOT EXISTS nileframe_project_approvals (
      id uuid PRIMARY KEY, client_id text NOT NULL, client_name text NOT NULL, owner uuid NOT NULL,
      grant_id uuid NOT NULL, scopes text[] NOT NULL, approved_at timestamptz,
      security_nonce text, expires_at timestamptz NOT NULL, UNIQUE(client_id,owner,grant_id)
    );
    CREATE TABLE IF NOT EXISTS nileframe_project_assets (
      client_id text NOT NULL, asset_id uuid NOT NULL, work_id uuid NOT NULL, upload_id uuid NOT NULL UNIQUE,
      owner uuid NOT NULL, installation_id uuid NOT NULL, generation integer NOT NULL,
      declared_sha256 text NOT NULL, input jsonb NOT NULL, media_id text UNIQUE,
      last_metadata jsonb NOT NULL DEFAULT '{}', metadata_revision integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(client_id,asset_id)
    );
    ALTER TABLE nileframe_project_assets ADD COLUMN IF NOT EXISTS project_data jsonb NOT NULL DEFAULT '{}';
    CREATE TABLE IF NOT EXISTS nileframe_project_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      client_id text NOT NULL, asset_id uuid NOT NULL, kind text NOT NULL,
      data jsonb NOT NULL, request_id text NOT NULL, input_hash text,
      at timestamptz NOT NULL DEFAULT now(), UNIQUE(client_id,asset_id,request_id)
    );
    CREATE INDEX IF NOT EXISTS project_events_cursor ON nileframe_project_events(client_id,asset_id,id);
    CREATE INDEX IF NOT EXISTS project_approvals_expiry ON nileframe_project_approvals(expires_at);
    ALTER TABLE nileframe_project_approvals ADD COLUMN IF NOT EXISTS dashboard_origin text;
    ALTER TABLE nileframe_project_approvals ADD COLUMN IF NOT EXISTS installation_id uuid;
    ALTER TABLE nileframe_project_approvals ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
    ALTER TABLE nileframe_project_approvals ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now();
    ALTER TABLE nileframe_project_approvals ADD COLUMN IF NOT EXISTS legacy_approval boolean NOT NULL DEFAULT false;
    CREATE TABLE IF NOT EXISTS nileframe_project_consents (
      dashboard_origin text NOT NULL, installation_id uuid NOT NULL,
      client_id text NOT NULL, owner uuid NOT NULL, scopes text[] NOT NULL,
      approved_at timestamptz, revoked_at timestamptz, approval_source text NOT NULL DEFAULT 'local',
      PRIMARY KEY(dashboard_origin,installation_id,client_id,owner)
    );
    ALTER TABLE nileframe_project_consents ADD COLUMN IF NOT EXISTS approval_source text NOT NULL DEFAULT 'local';
  `);
}).catch(error=>{ready=undefined;throw error;});}
