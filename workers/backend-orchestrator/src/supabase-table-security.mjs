const panelTables = [
  'album_media',
  'album_photo',
  'albums',
  'application_configuration',
  'auth_sms_verification_codes',
  'auth_user_favorites',
  'auth_users',
  'auth_verification_codes',
  'backend_activity_log',
  'backend_status_snapshot',
  'media',
  'media_deletion_queue',
  'media_panel_lock',
  'photos',
  'processing_configuration',
  'registered_upload_file_map',
  'site_access_configuration',
  'subtitle_languages',
  'upload_registration_hints',
  'video_processor_presence',
  'worker_registration_scan_cursor',
  'worker_registration_status',
  'worker_scan_lease',
  'worker_storage_scan_cursor',
].map(name => `'${name}'`).join(', ');

const triggerName = 'media_panel_public_table_security_v1';
const secureTable = `
  IF NOT target.relrowsecurity THEN
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target.relname);
  END IF;
  IF EXISTS (
    SELECT FROM pg_catalog.aclexplode(target.relacl) AS privilege
    LEFT JOIN pg_catalog.pg_roles AS role ON role.oid = privilege.grantee
    WHERE privilege.grantee = 0 OR role.rolname IN ('anon', 'authenticated')
  ) THEN
    EXECUTE format(
      'REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated',
      target.relname
    );
  END IF;
`;

const installed = `
  SELECT FROM pg_catalog.pg_event_trigger
  WHERE evtname = '${triggerName}' AND evtenabled IN ('O', 'A')
`;

// This check is shared by the panel and orchestrator. Only the first successful
// installation alters existing tables. Future tables are secured before commit.
export const installSupabaseTableSecuritySql = `
DO $install$
DECLARE
  target record;
BEGIN
  IF EXISTS (${installed}) THEN RETURN; END IF;

  PERFORM pg_catalog.set_config('lock_timeout', '5s', true);
  PERFORM pg_catalog.pg_advisory_xact_lock(1549155131, 1);
  IF EXISTS (${installed}) THEN RETURN; END IF;

  CREATE SCHEMA IF NOT EXISTS media_panel_internal;
  REVOKE ALL ON SCHEMA media_panel_internal FROM PUBLIC, anon, authenticated;
  CREATE OR REPLACE FUNCTION media_panel_internal.secure_new_public_table()
  RETURNS event_trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
  AS $secure_new_table$
  DECLARE
    target record;
  BEGIN
    FOR target IN
      SELECT relation.relname, relation.relrowsecurity, relation.relacl
      FROM pg_event_trigger_ddl_commands() AS ddl
      JOIN pg_class AS relation ON relation.oid = ddl.objid
      WHERE ddl.classid = 'pg_class'::regclass
        AND ddl.schema_name = 'public'
        AND relation.relkind IN ('r', 'p')
        AND relation.relname IN (${panelTables})
    LOOP
      ${secureTable}
    END LOOP;
  END;
  $secure_new_table$;
  REVOKE ALL ON FUNCTION media_panel_internal.secure_new_public_table()
    FROM PUBLIC, anon, authenticated;

  IF EXISTS (SELECT FROM pg_catalog.pg_event_trigger WHERE evtname = '${triggerName}') THEN
    ALTER EVENT TRIGGER ${triggerName} ENABLE;
  ELSE
    CREATE EVENT TRIGGER ${triggerName}
      ON ddl_command_end
      WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      EXECUTE FUNCTION media_panel_internal.secure_new_public_table();
  END IF;

  FOR target IN
    SELECT relation.relname, relation.relrowsecurity, relation.relacl
    FROM pg_catalog.pg_class AS relation
    JOIN pg_catalog.pg_namespace AS schema ON schema.oid = relation.relnamespace
    WHERE schema.nspname = 'public'
      AND relation.relkind IN ('r', 'p')
      AND relation.relname IN (${panelTables})
    ORDER BY relation.relname
  LOOP
    ${secureTable}
  END LOOP;
END;
$install$;
`;
