export const managedWorkerSchema = `
CREATE TABLE IF NOT EXISTS nileframe_github_accounts (
  id text PRIMARY KEY, owner uuid NOT NULL, login text NOT NULL,
  credential text NOT NULL, enabled boolean NOT NULL DEFAULT false,
  worker_limit integer NOT NULL DEFAULT 2 CHECK(worker_limit BETWEEN 1 AND 5),
  lease_token uuid, lease_until timestamptz, checked_at timestamptz,
  error text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE nileframe_github_accounts ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0;
ALTER TABLE nileframe_github_accounts ADD COLUMN IF NOT EXISTS backoff_until timestamptz;
ALTER TABLE nileframe_github_accounts ADD COLUMN IF NOT EXISTS provision_state text NOT NULL DEFAULT 'pending';
ALTER TABLE nileframe_github_accounts ADD COLUMN IF NOT EXISTS discovery_generation uuid;
ALTER TABLE nileframe_github_accounts ADD COLUMN IF NOT EXISTS discovery_page integer NOT NULL DEFAULT 1;
ALTER TABLE nileframe_github_accounts ADD COLUMN IF NOT EXISTS discovery_first boolean NOT NULL DEFAULT false;
ALTER TABLE nileframe_github_accounts ADD COLUMN IF NOT EXISTS fork_if_missing boolean NOT NULL DEFAULT true;
ALTER TABLE nileframe_github_accounts ADD COLUMN IF NOT EXISTS external_active integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS nileframe_github_repositories (
  id text PRIMARY KEY, account_id text NOT NULL REFERENCES nileframe_github_accounts(id),
  full_name text NOT NULL, branch text NOT NULL, enabled boolean NOT NULL DEFAULT false,
  ready_sha text, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS nileframe_github_runs (
  id uuid PRIMARY KEY, account_id text NOT NULL REFERENCES nileframe_github_accounts(id),
  repository_id text NOT NULL REFERENCES nileframe_github_repositories(id),
  repository_name text NOT NULL, branch text NOT NULL, sha text NOT NULL,
  state text NOT NULL CHECK(state IN ('reserved','uncertain','queued','in_progress','draining','completed','rejected')),
  github_run_id text UNIQUE, attempt text, conclusion text, url text,
  credential_hash text UNIQUE, credential_receipt text,
  busy boolean NOT NULL DEFAULT false, touched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
  start_before timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
  claim_until timestamptz NOT NULL DEFAULT now()+interval '345 minutes',
  expires_at timestamptz NOT NULL DEFAULT now()+interval '7 hours'
);
ALTER TABLE nileframe_github_repositories ADD COLUMN IF NOT EXISTS seen_generation uuid;
ALTER TABLE nileframe_github_repositories ADD COLUMN IF NOT EXISTS source_sha text;
ALTER TABLE nileframe_github_runs ADD COLUMN IF NOT EXISTS dispatch_attempted_at timestamptz;
CREATE INDEX IF NOT EXISTS nileframe_github_runs_active ON nileframe_github_runs(account_id,state);
CREATE INDEX IF NOT EXISTS nileframe_github_runs_recent ON nileframe_github_runs(created_at DESC);
CREATE TABLE IF NOT EXISTS nileframe_github_oauth (
  state_hash text PRIMARY KEY, owner uuid NOT NULL, verifier text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE TABLE IF NOT EXISTS nileframe_github_deliveries (
  id text PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS nileframe_github_pool (
  id boolean PRIMARY KEY DEFAULT true CHECK(id), next_tick timestamptz NOT NULL
);
ALTER TABLE nileframe_github_pool ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nileframe_github_pool FROM PUBLIC;
ALTER TABLE nileframe_github_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nileframe_github_deliveries FROM PUBLIC;
ALTER TABLE nileframe_github_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE nileframe_github_repositories ENABLE ROW LEVEL SECURITY;
ALTER TABLE nileframe_github_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE nileframe_github_oauth ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nileframe_github_accounts,nileframe_github_repositories,nileframe_github_runs,nileframe_github_oauth FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON nileframe_github_accounts,nileframe_github_repositories,nileframe_github_runs,nileframe_github_oauth FROM %I',role_name);
      EXECUTE format('REVOKE ALL ON nileframe_github_deliveries FROM %I',role_name);
      EXECUTE format('REVOKE ALL ON nileframe_github_pool FROM %I',role_name);
    END IF;
  END LOOP;
END $$;
`;
