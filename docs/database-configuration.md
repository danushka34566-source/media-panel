# Database-managed panel configuration

The panel requires only `DATABASE_URL` at deployment. `POSTGRES_URL` remains a
transition alias. Database TLS belongs in that connection URL (`sslmode`), since
the connection must work before application settings can be read. Platform values
such as `PORT`, `NODE_ENV`, resource limits and deployment metadata remain host settings.
Remote worker services keep their own generated deployment bindings.

## First run

1. Build/start with a reachable PostgreSQL database. The bootstrap creates a
   protected configuration row and generates a private authentication secret.
2. Visit `/setup`. Create the first owner and verify the runtime-log setup code.
   This public route closes once a super-admin exists.
3. The verified owner continues to the configuration checklist at
   `/admin/configuration` (`/admin/configuration/setup` redirects there).
   Simple switches save directly in their rows. Use Edit or Manage to open
   settings with fields or multiple options in a dialog.
   The original section order and sidebar also cover processing, access,
   static generation, groups and the dashboard connection.
4. Finish configuration with a panel URL and a complete storage connection.
   Optional providers can stay disabled. Rebuild/redeploy if indicated.

The ongoing editor is `/admin/configuration`. All reads that expose configuration
presence and all writes require a verified account with `manage-configuration`
permission. Database configuration is never a public setup API.

## Runtime and build behavior

Runtime reads use the database for Google, Resend, Text.lk, storage credentials,
automation credentials and registration recovery/history settings. Provider
availability follows its saved enable switch. Auth.js resolves Google lazily.
Storage requests and generated processor configuration use the current private
credentials. Saved private values are never sent to the configuration form.
When changing a storage destination and its credentials together, the database
retains a private binding for the old destination. Existing builds keep using
their destination's credentials during rollout; new credentials never go to the
old host. Credential-only rotations for the same destination apply immediately.

Public settings compiled into client bundles, locale imports, Next.js image
domains/quality, server display constants and static-generation selections need
a build. `next.config.ts` loads these from the database before compilation.
The compiler writes `.next/panel-configuration.json`, containing public settings
and hashes. Runtime uses that build's public settings until the matching build is
deployed, preventing disagreement between server and browser configuration.
The editor compares the saved build settings with that artifact and lists
pending rebuild changes. Runtime-only edits do not add a rebuild requirement.

Static optimization and processing retain their existing dedicated database
tables/editors; group and access settings also retain their existing authorities.
Legacy fallbacks are imported without replacing those saved settings.

## Legacy migration and protection

`pnpm config:migrate --env-file <file> --dry-run` performs the migration in a
transaction and rolls it back. Without `--dry-run`, the transaction commits.
The tool checks configuration retention, the existing auth secret, and account
and media row counts. It never prints values or connection URLs.

The migration creates/updates only `panel_configuration`. Existing settings win
over environment defaults on later runs; intentional blanks remain blank.
Provider aliases and legacy public settings are imported once. Existing auth
secrets remain unchanged, preserving session encryption and signed proofs.

`panel_configuration` enables RLS and revokes PUBLIC, `anon` and `authenticated`
access. The database owner connection can read private settings. Database access
and backups must therefore be kept private. No second deployment encryption key
is required. The auth secret is system managed and cannot be edited or cleared
through the generic configuration API.

Saves validate allowlisted fields and providers and compare revisions atomically.
Concurrent editors receive a conflict instead of silently losing changes.
Blank secret inputs retain saved credentials; clearing requires an explicit
Clear action and compatible provider enable settings. Driver errors are not
forwarded to the editor. Database read failures do not reactivate old env secrets.

For local work, `pnpm dev` supports `.env.dev`; production builds use standard
Next.js environment loading, including `.env.production`. Keep development and
production database URLs separate. Import each environment independently before
removing its redundant settings. Do not copy the production configuration row to
development: that would also copy its session and provider secrets.

The development and production configuration migrations for this checkout were
verified independently on 2026-12-17. Active `.env.dev` and `.env.production`
files now contain the database URL (plus the existing production memory limit).
Ignored `.env.dev.pre-db-config` and `.env.production.pre-db-config` files retain
the prior local configuration for rollback. No media/account data was edited.
