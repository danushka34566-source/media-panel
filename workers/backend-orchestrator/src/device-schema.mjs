export const processorDeviceSchema = `
  CREATE TABLE IF NOT EXISTS nileframe_processor_devices (
    id uuid PRIMARY KEY, owner uuid NOT NULL, credential_hash text NOT NULL UNIQUE,
    name text NOT NULL, touched_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL, revoked_at timestamptz
  );
  CREATE TABLE IF NOT EXISTS nileframe_processor_assignments (
    media_id text PRIMARY KEY,
    device_id uuid NOT NULL REFERENCES nileframe_processor_devices(id)
  );
`;
