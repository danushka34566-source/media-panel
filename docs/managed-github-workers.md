# Managed GitHub processors

The Media Panel now has **Workers** at `/admin/workers`. The old `/admin/stats` URL redirects there. Activity, registration, processing recovery and logs stay together; processor configuration moves from Settings into Workers. Settings links to the new control center.

## Configuration

Open **Workers / Configuration / Configure GitHub**, or **Settings / GitHub workers**. Enter the OAuth App client ID and client secret, then save. This uses the same masked, revision-checked, database-backed editor as Google and SMS. Blank secret fields preserve the saved secret; explicit removal stays removed after restarting. Changes apply at runtime without a restart or rebuild.

Workers reuse the existing **Panel URL** from Settings. There is no separate worker panel URL. The form displays the exact authorization callback to copy into your GitHub OAuth App.

Create a **GitHub OAuth App**. No GitHub App private key or personal access token is required. Changing OAuth Apps requires reconnecting accounts. Keep the existing panel authentication secret unchanged.

The client ID and secret environment variables are optional first-start imports. Existing database values, including explicit clears, take precedence. Normal setup uses the settings form.

OAuth authorization callback:

```text
https://YOUR-MEDIA-PANEL/api/workers/github/callback
```

Repository completion webhook, created automatically during synchronization when its secret is configured:

```text
https://YOUR-MEDIA-PANEL/api/workers/github/webhook
```

The OAuth scopes are `repo`, `workflow`, `read:user` and `admin:repo_hook`. Repository contents/workflow access permits full-project forking and narrowly scoped processor updates. Hook access permits installation of this panel's completion notification. Existing unrelated hooks are preserved.

Persistent Node hosts reconcile every minute. The timer starts independently of credentials being present at boot, so credentials saved later work immediately. The optional host switch `NILEFRAME_GITHUB_SCHEDULER=0` disables that timer.

Repository notifications and external recovery scheduling are optional advanced integrations, editable in Settings / Advanced. Their legacy secrets are imported into private database configuration and read at runtime. Neither secret is required for normal persistent hosting. Suspended/serverless hosts still need an external authenticated call to `/api/workers/tick` every minute. Browser polling does not replace a recovery scheduler. Heartbeats and account changes provide additional wakeups.

Builds initialize configuration but never start background processing, Dashboard synchronization or GitHub dispatch. The build process is explicitly marked before instrumentation runs.

## Account and repository setup

1. Sign in as a verified local administrator and open Workers / Accounts.
2. Connect a GitHub account. Its encrypted authorization belongs to that local administrator. A GitHub user ID can only be connected once; another local administrator cannot silently take it over.
3. Setup discovers owned compatible repositories in resumable pages of 20. Repository IDs and fork source/parent IDs survive renames. Independent copies can identify themselves through the versioned `.nileframe-project.json` marker.
4. If completed discovery finds no compatible repository, setup forks the **full `iamnadith/nileframe` project**, immutable source ID `1331389790`. It does not create a separate worker repository. A single first-time match is selected automatically. Multiple matches remain visible for explicit selection; subsequent scans preserve selection.
5. Selected repositories receive the managed workflow and processor source. Accounts start paused so the administrator can inspect the selection, choose a limit from one through five, then enable processing.

Discovery resumes on future recovery ticks. The Discover and Reuse or fork buttons also advance it. A fork still being prepared by GitHub can be retried without creating an unrelated repository. Repository ownership is checked again before use. A transferred or inaccessible copy pauses new dispatch and shows a diagnostic.

Synchronization updates only `.github/workflows/managed-processor.yml`, `.nileframe-project.json` and the managed `workers/backend-processor` subtree. It excludes environment files, installed dependencies and build output; obsolete managed source files are removed. Other application files and repository history are preserved. Git tree updates use the actual base tree and a non-forced ref update. Upstream processor changes and renamed/default branches are checked before dispatching new work. No processor master secret is written into a fork, workflow input or GitHub repository secret.

For a single Next.js server, turn off **Separate backend orchestrator** under Workers / Configuration after configuring panel storage. Existing separate orchestrators can remain selected. Managed GitHub processors connect through the panel API without a manually shared processor secret.

A separate deployed orchestrator must advertise `managedProcessorProtocol: 1`; update it alongside the panel. The panel-local orchestrator uses the current implementation automatically. Existing desktop enrollment and manually configured processor workflows remain supported.

## Capacity, identity and recovery

- Fresh queue counts determine demand. A file does not receive its own workflow forever: each runner processes successive claims. Managed runners claim one video at a time. Registration demand includes due copy checks and eligible recovery, bounded by registration capacity.
- The configured account limit is shared across all registered related repositories, including disabled copies and recognized manual legacy processor runs. At most five slots are available per connected GitHub account. A single GitHub identity cannot multiply this limit by reconnecting.
- Reservations commit under PostgreSQL row/advisory locks before the GitHub dispatch call. Cross-account reservations also share a transaction lock so several hosts cannot each reserve runners for the same small backlog.
- A lost dispatch response stays uncertain and occupies capacity. Confirmed HTTP rejection releases that reservation; an unattempted reservation abandoned by a crashed process can be safely retired. An uncertain dispatch is never blindly retried or automatically declared complete simply because its heartbeat is missing.
- Run names contain the reservation ID. Reconciliation checks repository IDs, exact commit IDs and GitHub's authoritative run status. Queued and waiting runs older than a day are included. A completed workflow frees its slot only after GitHub reports completion. Unexpected commits are denied startup and cancelled/reconciled.
- Startup exchanges GitHub OIDC for a scoped, expiring processor credential. Issuer, audience, repository ID/name/owner, actor, workflow/ref, commit, run ID and first attempt must match the reservation. Re-runs cannot reuse a completed reservation. A repeated valid exchange for the same run returns its original encrypted receipt.
- Run credentials require the owning local administrator to remain active. Disabling an account or lowering its limit drains affected runners: no new claims, existing assignments may finish. Removing the administrator's privileges pauses the account and prevents further processing.
- Processors stop after 60 seconds without useful work. They stop claiming before the 345-minute process window, with a hard GitHub job limit of 360 minutes. Rollover releases unfinished managed work to the queue and retains its media ID. Lost runners also use the existing stale-processing recovery lease. Arbitrarily large encodes are not guaranteed to finish inside GitHub's execution limit.
- Completion, failure, heartbeat, canonical URL swaps and release are fenced against the current device assignment. Completion also checks the artifact filename against the exact media source. A stale runner cannot mark another runner's assignment ready or failed.
- Workflow failures use increasing retry backoff, capped at an hour. API/permission/rate-limit failures stop new dispatch and remain visible. Reconciliation can still retire completed runs while the processing backend is unavailable.
- Disconnect refuses while active/uncertain reservations remain. It removes saved local credentials and history after runs finish. It does not delete repositories, remote media or GitHub's account-level OAuth grant. The user can revoke that grant in GitHub settings.

An unresolved uncertain dispatch deliberately requires investigation rather than releasing an unproven slot. Inspect Actions and use Reconcile runs. GitHub outages, organization policies, billing limits and suspended hosts can delay work; queue identity remains in PostgreSQL throughout.

## Verification

```sh
pnpm exec jest src/processing/github src/integrations/authorization/consent.test.ts src/integrations/metadata/metadata.test.ts src/integrations/groups/api.test.ts --runInBand
pnpm exec tsc --noEmit --incremental false
node tools/audit-workers-ui.mjs
node --experimental-strip-types --test tools/audit-worker-oidc.mjs workers/backend-orchestrator/test/*.test.mjs
node tools/audit-managed-workers.mjs
node tools/audit-managed-workers.mjs --build
```

The PostgreSQL audit needs `initdb` and `pg_ctl`; set `NILEFRAME_TEST_PG_BIN` to their directory if they are not on PATH. It creates a fresh loopback-only PostgreSQL cluster with a random password and a disposable `nfworkers_*` database, stops it afterward and never reads a production connection URL. The optional build runs in an isolated project copy without environment files or deployment credentials. The UI audit uses installed Chrome and benign fixtures.

Local verification on 2026-12-21:

| Check | Result |
| --- | --- |
| Worker, consent, metadata and custom-group Jest regressions | 91 tests / 9 suites passed. |
| Real PostgreSQL reservation and policy audit | 25 tests / 2 suites passed, including concurrent hosts and accounts. |
| Real processing API and database scenario | Distinct atomic claims, stale-write rejection, exact-ID release/reclaim and due-copy demand passed. |
| Native orchestrator and token verification | 80 passed; the database-only case is executed separately by the PostgreSQL audit. |
| Processor tests | All 23 passed, including controlled-clock idle and runtime bounds. |
| Browser layout and controls | Passed at 360, 390, 768, 1024 and 1440 pixels; confirmations and API outage recovery checked. |
| Production build and full TypeScript check | Passed against an isolated database/project copy. |
| Scoped ESLint | Zero errors; repository style/line-length warnings remain. |

Coverage includes repository rename/duplicate discovery, resumable paging, fork fallback, token rotation and credential identity, allowlisted/non-forced source synchronization, permissions/origin checks, OIDC claim policy, one-job claims, assigned-media authorization, revocation, demand-based dispatch, uncertain responses, failure backoff, real concurrent reservations across hosts/accounts, atomic distinct-media claims, stale write rejection, rollover identity, idle timing, responsive layouts, confirmation refusal and retained cards during API failure.

Local checks do not establish that a deployed OAuth callback, public OIDC exchange, repository webhook, hosting scheduler or six-hour GitHub run has completed successfully. After deployment, connect a test account, verify automatic setup, run a short benign sample and confirm its exact media ID, logs, completion webhook, idle exit and next scheduler tick before enabling a large queue.

Runtime configuration follow-up, 2026-12-22: 66 tests across 10 suites passed, covering database persistence, secret redaction/preservation/removal, the legacy scheduler-secret alias, runtime credential changes, origin authorization and the shared editor. Browser checks passed at the five widths above, including saving and reopening the GitHub configuration dialog. The isolated production build, real PostgreSQL reservation audit and native processing API scenario passed. Full TypeScript checking passed. Optional notification/scheduler fields were subsequently exposed in Advanced settings and covered by the final configuration regressions and TypeScript check. No deployed OAuth or live Actions dispatch was exercised by these checks.

References: [Actions limits](https://docs.github.com/en/actions/reference/limits), [OAuth authorization](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps), [OIDC claims](https://docs.github.com/en/actions/reference/security/oidc), [workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event).
