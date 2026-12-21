# Media Panel

See [Managed GitHub processors](docs/managed-github-workers.md) for the Workers
control center, GitHub account setup, automatic repository provisioning and
runner scheduling.

See [Groups and processing configuration](docs/groups-configuration.md) for
managing built-in/custom groups and the service setup dialogs.
See [Registration and approval](docs/account-registration.md) for optional
administrator review of new accounts.

### A private home for your photos and videos

Media Panel is a self-hosted media library for people who want their own
collection, their own storage, and a little more control than a typical photo
service offers. It brings together a calm browsing experience, rich metadata,
albums and tags, full video support, and an administration panel for the work
that happens behind the scenes.

The application is built with Next.js and PostgreSQL. Media bytes live in a
Drive gateway or Cloudflare R2, while a Cloudflare Worker takes care of durable
registration and an optional processor creates video derivatives.

This project grew out of and is substantially evolved from
[Sam Becker's EXIF Photo Blog](https://github.com/sambecker/exif-photo-blog),
especially its metadata-focused browsing ideas. It is now its own application,
with its own storage model, authentication, workers, registration lifecycle,
and deployment workflow.

> Project status: this is a vibe-coded, AI-assisted project under active
> development. It can contain bugs, incomplete behavior, and rough edges even
> when a feature appears to work. Review changes before production use, keep
> database and storage backups, test uploads and deletions with non-critical
> media first, and report reproducible failures with the relevant logs and
> deployment version. The project is being continuously audited and improved.

## What you get

- Authenticated media library with albums, tags, favourites, search, sorting,
  public pages, and responsive photo/video views.
- Direct-to-storage uploads and a resumable Windows folder uploader.
- Drive gateway or Cloudflare R2 storage. Complete Drive configuration takes
  priority over R2.
- PostgreSQL metadata using either Neon or Supabase.
- FIFO, resumable registration with per-file status and safe source cleanup.
- Optional video processing for previews, posters, subtitles, stream files, and
  HLS artifacts.

If you only want the short version: configure PostgreSQL and one storage
provider, start the panel, create the first admin at `/setup`, upload one test
file, and then connect the registration Worker. The rest of the system can be
added as your library grows.

## Contents

- [Requirements](#requirements)
- [Local setup](#local-setup)
- [Managed configuration](#managed-configuration)
- [Database and storage](#database-setup-neon-or-supabase)
- [Configuration behavior](docs/database-configuration.md)
- [Media lifecycle](#media-lifecycle-and-worker-states)
- [Uploading and video processing](#uploading-media)
- [Worker deployment](#deploying-the-cloudflare-registration-worker)
- [Development and release checks](#development-and-verification)
- [Troubleshooting](#troubleshooting-quick-reference)
- [Contributing and adapting](#contributing-and-adapting)
- [Security](#security-and-operations)

```text
Browser / folder uploader
          |
          v
Drive gateway or Cloudflare R2  <--- media bytes stay here
          |
          v
Cloudflare Backend Orchestrator ---> PostgreSQL media records
          |
          +--> registration queue --> optional Backend Processor
                                      |
                                      v
                              previews / HLS / subtitles

Next.js Media Panel <------------------- PostgreSQL + storage URLs
```

Upload, registration, and processing are separate phases. A file visible in
storage is only **detected**; it becomes library media after the orchestrator
commits its media row and upload mapping.

## Requirements

- Node.js 22 or newer
- pnpm 10 or newer
- PostgreSQL-compatible database: Neon or Supabase
- Drive gateway or Cloudflare R2
- Cloudflare account for the registration Worker
- Python 3 on Windows if the folder uploader is used

## Local setup

```bash
git clone https://github.com/iamnadith/media-panel.git
cd media-panel
pnpm install
cp .env.example .env       # PowerShell: Copy-Item .env.example .env
pnpm dev
```

Open `/setup` to create the first super-admin. Enter your first and last name,
email, username, and password in separate steps. Setup checks email and username availability
as you enter them. Verify with the code marked `Media Panel setup OTP` in the
running panel's logs. You can also use a configured Google account to create the
first super-admin after entering the code. Once a super-admin exists, `/setup`
closes. Use Admin Configuration to confirm processing and storage settings.

With registrations enabled, `/sign-up` collects the user's name, email, username,
then password and confirmation in four steps. Email and username availability
checks run while typing and again when the account is created. Email verification
continues through the existing verification page.

Sign-in and sign-up share the same compact layout and linked legal notice.
`/terms` and `/privacy` are readable without an account, including before setup
and on a private installation. Their text describes the self-hosted service;
operators should review it for their identity, contact details, providers and
local requirements before publishing an installation.

The only required panel environment value is `DATABASE_URL`. The first build
imports existing application environment settings into protected PostgreSQL
configuration, retains the current authentication secret, or creates one securely.
After owner verification, `/admin/settings/setup` opens the existing
**Admin → Configuration** checklist. Simple switches save directly in the row;
use Edit or Manage for settings with fields or multiple options.

### Run the panel with Docker

Supply the database URL as a BuildKit secret for the build and as an environment
value at runtime. Builds need database connectivity because browser and image
configuration are compiled from the database.

```bash
docker build --secret id=DATABASE_URL,env=DATABASE_URL -t media-panel .
docker run --rm -e DATABASE_URL -p 3000:3000 media-panel
```

Alternatively, a local ignored `.env.docker` file may contain the database URL for
an existing build pipeline. Keep it out of source control and container runtime
layers. Do not pass credentials as Docker build arguments. Runtime configuration
is read from the database; build-dependent changes show **Rebuild & redeploy
required** until a matching build is running.

### Transition an existing installation

```bash
pnpm config:migrate --env-file .env.production --dry-run
pnpm config:migrate --env-file .env.production
pnpm config:migrate --env-file .env.dev --dry-run
pnpm config:migrate --env-file .env.dev
```

Migration is additive and idempotent. It imports configuration without changing
accounts, media, roles or existing integration tables. Existing database values
win on later runs, including intentionally cleared credentials. Output contains
only a target fingerprint and verification metadata, never credentials. Keep the
old environment securely until migration and the new deployment are verified.

`pnpm dev` reads an optional `.env.dev`; standard Next.js environment files also
work. Use a different database URL for development and production. The legacy
`POSTGRES_URL` alias remains supported during transition. See
[configuration behavior and migration](docs/database-configuration.md).

## Database setup: Neon or Supabase

Use the provider's PostgreSQL URL as `DATABASE_URL`. Existing Neon and Supabase
connections retain their provider defaults for compatibility. Put an explicit
`sslmode=verify-full` in the URL to validate TLS certificates, or `sslmode=disable`
for a local connection. No separate SSL environment variable is required.
Use the owner connection role so the panel can install its schema and table
security. Configuration tables enable row-level security and revoke public,
anonymous and authenticated Data API access.

## Managed configuration

**Admin ? Configuration** contains site identity, URLs, language, Drive/R2,
Google, Resend, Text.lk SMS, upload options, display, sharing, analytics and
advanced options. Separate sections retain access/registration approval,
static optimization, library groups and
the dashboard connection. Only a verified super-admin can change configuration.
Processing setup and advanced controls now live in **Admin / Workers / Configuration**.

Provider credentials, email/SMS availability and automation keys apply at runtime.
Settings embedded in browser bundles, locale imports, image domains/quality,
server-rendered display configuration and static generation require the normal
build/redeployment. The panel lists the pending settings and compares them with
the running build snapshot. Saving settings never claims to deploy a new build.

Worker hosts remain separate services: use their generated deployment settings
or existing worker setup instructions. The panel itself only requires its database
URL; it does not require operators to maintain duplicate provider environment values.

## Media lifecycle and worker states

The system deliberately separates the following stages:

```text
local file -> upload -> storage object -> worker detection
           -> registration -> media row + registered file map
           -> optional video processing -> playback derivatives
           -> deletion queue -> storage cleanup + media removal
```

Useful registration states include `detected`, `registering`, `registered`,
`completed`, `retrying`, `failed`, and `cancelled` (the exact display text may
vary by page). Registration is durable and resumable. The Worker uses bounded,
oldest-first work, leases, per-file status, and retry/backoff handling; a large
file can remain in a waiting state while Drive completes a copy. Do not upload
the same file repeatedly just because the UI still says `registering`.

For a registration incident, check in this order:

1. Storage object existence, size, and read permissions.
2. Panel **Admin -> Processing** status and per-file registration records.
3. Worker `/health`, then authorized `/status` and `/logs`.
4. Worker deployment/build marker and cron activity.
5. PostgreSQL registration status, scan lease, and registered-file mapping.

Deletion is also asynchronous. The panel should immediately report the number
of files queued, then update per-file progress while the worker removes source,
poster, preview, and registered-upload objects. A UI spinner is not proof that
the file is still being deleted; the queue status and Worker logs are the
authoritative evidence.

## Main routes and operational endpoints

| Area | Routes |
| --- | --- |
| Public library | `/`, `/full`, `/grid`, `/recents`, `/favorites`, `/search`, and entity pages such as `/album/...`, `/tag/...`, `/studio/...`, `/performer/...`, `/year/...`, `/lens/...`, `/shot-on/...`, `/recipe/...`, `/film/...`, and `/focal/...`. |
| Public media | `/<photoId>` and entity-scoped media detail routes. |
| Admin | `/admin/media`, `/admin/uploads`, `/admin/processing`, `/admin/insights`, `/admin/workers`, `/admin/settings`, and entity management pages. `/admin/stats` redirects to Workers. |
| Auth/setup | `/setup`, `/sign-in`, `/sign-up`, `/profile`, password reset, and verification routes. |
| Panel APIs | Authenticated media, upload, processing, deletion-status, full-video, subtitle, storage, revalidation, and deployment-config endpoints. |
| Worker | `/health`, `/status`, `/logs`, registration/recovery endpoints, and the scheduled scan. |

Do not expose authenticated Worker endpoints publicly. Use the configured
Bearer secret and least-privilege Cloudflare credentials.

## Uploading media

The browser uploader is suitable for normal uploads and uses the configured
storage provider. The Windows folder uploader is resumable and stores its state
outside the repository under the platform's application-data directory. It
keeps completed multipart work, supports retries and bounded file/part
concurrency, and uploads files only; the Worker remains responsible for
registration.

```powershell
pnpm upload:folder
```

Use the GUI to enter the Drive URL, API key, project, bucket, source folder,
recursive mode, file/part concurrency, and part size. For a stopped upload,
restart the uploader with the same profile and source folder so its state can
resume. Do not delete its state file while recovery is needed. Credentials are
kept separately from the upload trace and should never be committed.

The uploader's successful message means the object reached storage, not that a
media row already exists. Wait for the Worker scan and verify the file in Admin
Processing before treating the upload as registered.

## Video processing and playback

Video registration and video derivative processing are independent. The
optional processor can create posters, previews, subtitles, compatibility
streams, and HLS artifacts depending on the enabled configuration and source
media. Original video delivery remains the fallback and should be tested before
relying on a derivative.

For large files, keep processing concurrency bounded, allow enough temporary
disk space for FFmpeg, and use a bounded one-batch diagnostic run when
investigating processor failures.
Inspect orchestrator job state and processor output before retrying a failed
job. Repeated retries without checking the underlying storage, range request,
or FFmpeg error can create unnecessary work.

## Testing and release checklist

Before a release or deployment:

```bash
pnpm install
pnpm exec tsc --noEmit
pnpm lint
pnpm test -- --runInBand
pnpm build

cd workers/backend-orchestrator
pnpm install
pnpm test
pnpm run build

cd ../backend-processor
pnpm install
pnpm test
pnpm run build
```

Then verify a staging or test account with one image, one video, a large or
slow registration, a delete of one file and a batch delete, a public page, a
media detail page, and an authenticated admin page. Confirm that the deployed
Worker health response reports the expected build marker. A local build does
not prove that the deployed Worker, database, Drive endpoint, or storage CORS
configuration is healthy.

## Troubleshooting quick reference

| Symptom | First checks |
| --- | --- |
| Upload completed but media is missing | Confirm the storage object, Worker cron/health, registration record, and scan lease. |
| Registration retries repeatedly | Check Drive copy/readability, object size, endpoint logs, stale lease recovery, and the deployed Worker version before increasing retries. |
| Large files take a long time | Keep one bounded job per pass, verify range/copy support and timeouts, and allow the next scheduled pass to resume it. |
| Admin stats are empty | Confirm auth capability, database connection, automatic table creation, and Worker status tables. |
| Video will not play | Test original delivery and an authorized range request, then inspect poster/stream/HLS/processor status. |
| Public page is slow | Check static optimization switches in **Configuration -> Performance**, storage delivery latency, image derivatives, and cache headers. |
| Delete appears stuck | Check the deletion queue endpoint and Worker logs; queue acceptance and storage cleanup are separate events. |
| Browser upload fails | Check provider CORS, allowed methods/headers, public origin, multipart part size, and presigned URL expiry. |
| TLS/database errors | Verify the actual PostgreSQL provider/URI and SSL mode. A TLS handshake error is not a SQL query error. |

When reporting a bug, include the route, browser/device, media ID or safe file
identifier, timestamp with timezone, panel deployment version, Worker build
marker, and the relevant redacted log lines. Never include passwords, bearer
tokens, database URIs, or storage secrets.

## Contributing and adapting

Make the project your own. Anyone working with the repository can fork it,
modify the UI, replace a storage or messaging provider, add features, fix bugs,
or adapt the deployment to fit their own library. The codebase is intentionally
open to experimentation while it is being actively improved.

Before sharing a change, run the relevant tests and build, check the complete
media lifecycle with safe test files, and document any new environment
variables or database behavior. Keep credentials, personal media, generated
`.env` files, and production data out of commits. There is currently no license
file in this repository, so add the license that matches your intended use
before redistributing it as a separate product.

## Deploying the Cloudflare registration Worker

The Worker source is in [`workers/backend-orchestrator`](workers/backend-orchestrator).
Its Wrangler configuration enables invocation logs and a `* * * * *` schedule.

### Panel-assisted deployment

The deployment script requests Worker secret configuration from the panel's
`/api/processing/deployment-config` endpoint, writes it to a temporary protected
file, and runs Wrangler:

```powershell
cd workers/backend-orchestrator
$env:MEDIA_PANEL_BASE_URL = 'https://your-panel.example.com'
$env:BACKEND_ORCHESTRATOR_SHARED_SECRET = 'your-worker-secret'
pnpm install
pnpm test
pnpm run build
pnpm run deploy
```

The panel URL must be reachable from the deployment machine and the shared
secret must match the panel environment. Never commit the generated secrets
file.

### Direct Wrangler deployment

```powershell
cd workers/backend-orchestrator
pnpm install
pnpm exec wrangler login
pnpm run deploy:direct
```

For CI, use a scoped `CLOUDFLARE_API_TOKEN` with Workers Scripts edit/deploy
permissions and the correct Cloudflare account. Never print the token. Verify:

```powershell
Invoke-RestMethod https://your-orchestrator.workers.dev/health
```

The response includes the build marker. Authorized diagnostics are `GET
/status` and `GET /logs` with `Authorization: Bearer <BACKEND_ORCHESTRATOR_SHARED_SECRET>`.

## Video processor

The optional processor in [`workers/backend-processor`](workers/backend-processor)
claims video jobs and creates derivatives:

```bash
cd workers/backend-processor
npm ci
npm run build
npm start
```

It requires `BACKEND_ORCHESTRATOR_BASE_URL` and
`BACKEND_PROCESSOR_SHARED_SECRET`.

## GitHub Actions

The repository ships `.github/workflows/backend-processor.yml`. Pushes and pull
requests affecting `workers/backend-processor` run its build. A manual
`workflow_dispatch` runs one batch or a bounded number of minutes.

Add these under **Settings → Secrets and variables → Actions**:

- Secret: `BACKEND_PROCESSOR_SHARED_SECRET`
- Variable or secret: `BACKEND_ORCHESTRATOR_BASE_URL`

If `workers/backend-processor/.env` exists, the workflow uses it; otherwise it
creates a temporary environment file from those settings. Never commit that
file or database/storage secrets.

The orchestrator is deployed through Wrangler/panel-assisted deployment above.
If GitHub should deploy it automatically, create a separate protected workflow
for `workers/backend-orchestrator` and store a scoped `CLOUDFLARE_API_TOKEN` as
a GitHub secret. Keep production deployment secrets out of workflow output.

## Folder uploader

On Windows, install Python 3 and run:

```powershell
pnpm upload:folder
```

Uploads finish independently from registration. A new object may remain
`detected` or `registering` while the Worker verifies storage and commits it.

## Development and verification

```bash
pnpm lint
pnpm test
pnpm build
cd workers/backend-orchestrator
pnpm test
pnpm run build
```

After deployment, verify `/health`, then inspect `/status` and `/logs`. A
successful scan reports `scan_completed`; a successful file reports
`media_registered`. `registration_waiting_for_storage` means the source exists
but the generated destination is not readable yet and will be retried.

## Security and operations

- Never commit `.env`, PostgreSQL URIs, storage credentials, API keys, or Worker
  secrets.
- Keep `POSTGRES_URL` server-side; never use a `NEXT_PUBLIC_*` database value.
- Use distinct long random secrets for auth, orchestrator, processor, and
  automation access.
- Keep storage write credentials server-side and configure CORS only for required
  panel origins.
- `DISABLE_POSTGRES_SSL=1` removes client-side TLS for Supabase compatibility;
  use it only when necessary and protect the deployment environment.
- Treat media URLs, bucket origins, and public-page settings as part of the
  privacy model.

## Credits

Media Panel began as a customized foundation from
[EXIF Photo Blog by Sam Becker](https://github.com/sambecker/exif-photo-blog).
The current repository has its own media workflow, deployment model, storage
integration, authentication, and worker services.


## Nileframe Windows and connected access

See the [Windows app and connected access guide](desktop/README.md) for dashboard enrollment, the versioned API, uploads, dedicated processors, and the separate orchestration worker toggle.
