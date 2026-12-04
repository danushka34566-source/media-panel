-- Run in the Media Panel Supabase project's SQL Editor after app and worker setup.
-- Media Panel and its workers connect directly as the table owner or a role
-- with BYPASSRLS. Supabase Data API roles do not need access to these tables.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $hardening$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'album_media',
    'album_photo',
    'albums',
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
    'worker_storage_scan_cursor'
  ] LOOP
    -- Some tables are created lazily or only on particular deployments.
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS relation
      JOIN pg_catalog.pg_namespace AS schema ON schema.oid = relation.relnamespace
      WHERE schema.nspname = 'public'
        AND relation.relname = table_name
        AND relation.relkind IN ('r', 'p')
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated',
        table_name
      );
    END IF;
  END LOOP;
END;
$hardening$;

COMMIT;
