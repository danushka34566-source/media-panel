# Nileframe desktop and connected access

Nileframe Dashboard is a separate Next.js service. This repository contains the hosted media panel, its connector, the Windows app under `desktop/`, and both backend services under `workers/`.

## Configuration

1. Configure the dashboard origin in `src/access/dashboard-config.ts` or set `NILEFRAME_ACCESS_ORIGIN`. The connector automatically reuses the panel's existing app URL, including its Vercel production/preview URL, or its existing `AUTH_URL` when pinned. No separate panel-origin variable is needed. The production dashboard verifies the panel on HTTPS port 443. A reverse proxy can forward this to the panel's internal port.
2. As a panel admin, open **Nileframe Access settings**, enable **Dashboard sync**, and save. Approve on the dashboard's **Connect a panel** page. The dashboard verifies the panel's origin, issues a key, and the panel starts syncing automatically. Registration and local processor preferences are managed per device in the Windows app; the panel enforces current account permissions.
3. Under **Processing**, enable **Use separate orchestration worker** to use the remote worker. Disable it to run its scheduling, registration, recovery, cleanup, status, and log handlers inside the panel using the existing database and storage configuration.
4. Configure dedicated video processors with `MEDIA_PANEL_BASE_URL=https://panel.example.com` and the panel's processor credential. The processor uses the same website address after either orchestration mode is selected. Existing processors configured directly against the worker still accept the legacy `BACKEND_ORCHESTRATOR_BASE_URL`. Move their configuration to the website before switching modes.
5. To develop the Windows app, use Node 22.18 or newer and run `pnpm install` in `desktop/`. Set `NILEFRAME_DESKTOP_ORIGIN` to your dashboard origin and run `pnpm dev`. For a Windows installer, set that variable to the dashboard's HTTPS origin and run `pnpm package:win`. The command validates the address before preparing the video tools and embeds it in the app. Configure your signing certificate in the packaging environment if distributing signed installers.

The Windows x64 build downloads and checks the SHA-256 digest of the pinned FFmpeg Essentials archive, then bundles FFmpeg, FFprobe, and their license. A dedicated processor can use explicitly configured `FFMPEG_PATH` and `FFPROBE_PATH` binaries. [Windows build release and source](https://github.com/GyanD/codexffmpeg/releases/tag/9.1)

## Windows workflow

The Windows installer detects per-user and machine-wide installations. Its maintenance page offers Repair for the bundled version, Update when this installer is newer, and Uninstall through the installed uninstaller. An older installer cannot replace a newer version through this page. For a per-user installation, Install for all users requests administrator elevation through the standard installer flow. This compares the installer with installed versions; it does not query an online release feed. New installations choose their scope and folder, then select desktop and Start Menu shortcuts independently. Both shortcuts are selected by default, and the choices are saved for later installers. The final page also offers a launch checkbox.

Electron opens the selected installation in an isolated browser view. The local launcher manages the account, protected sessions, file picker, upload journal, and portable processor controls. The panel has the final say on local permissions.

Use the compact window toolbar to open **My Panels**, **Uploads**, or **Sign out**. While viewing a panel, **Switch panel** in its profile menu opens the panel directory inside Media Panel when another linked panel is available. Opening another panel uses the native isolated handoff. The encrypted directory session remains valid across app restarts until it expires or is revoked. The launcher reopens the last panel if it is still linked. After first sign-in, it opens the only linked panel or shows the picker if several panels are available. An empty picker shows **Connect an existing panel** with setup instructions.

Opening Nileframe again brings the existing window forward. Each Windows profile has one process managing its upload queue. [Electron application lifecycle](https://www.electronjs.org/docs/latest/api/app#apprequestsingleinstancelockadditionaldata)

My Panels lets you search by name or address, refresh the directory, and open or link a panel. The top toolbar's **View** menu provides reload, zoom, actual size, full screen, minimize, and exit. Zoom applies to the visible panel or launcher page. **Theme** lets you follow Windows or use Light or Dark. The app restores your theme and normal window size when it opens. It fits the window within the current display's work area. At narrow widths, **Return to panel** and **Sign out** are in the **View** menu.

Open a panel, then use **Uploads** to manage the local queue. **Add files** and **Add folder** use the selected destination and its upload settings. Uploads send original bytes directly to Drive or R2. **Settings > Register uploaded files** is enabled by default. It submits files once storage confirms them. When disabled, uploads wait for registration; enable it again to register waiting uploads from the queue. Registration creates the catalog entry through the selected panel and sends videos to the dedicated processor queue.

For R2 uploads, the app computes a checksum from each file part and the panel signs it into the storage grant. R2 verifies the bytes during transfer. A restarted multipart upload reuses saved receipts and requests fresh grants for outstanding parts. [Cloudflare R2 S3 compatibility](https://developers.cloudflare.com/r2/api/s3/api/#object-level-operations)

If dashboard access changes while a file picker is open, reopen the picker after your access is restored. If access changes during a transfer, the queue saves any completed part receipt and pauses before requesting another part or registering the upload. Reconnect and select **Retry** to continue from the saved receipts.

An active admin or superadmin can enable **Process video on this PC** in app Settings (disabled by default). The launcher starts the same processor code used by the standalone processor and assigns the admin's submitted video jobs to it. Device credentials expire and are checked against the current panel role on every request. Disabling the device stops the child process and revokes the credential. An offline device's pending assignments become eligible for other processors after the heartbeat grace period. Update the external orchestrator to a version that advertises processor device support before pairing with it.

## Local sessions and app security

**Settings > Keep panel sessions after closing** is enabled by default. Each account and panel origin has its own persistent Electron partition. The initial dashboard-driven launch uses an authorized handoff. Normal in-panel switching obtains the linked directory from the current panel and checks the destination partition directly: a verified local session opens the panel, an expired session opens its own sign-in, and pending MFA opens its own verification. It never starts dashboard browser sign-in for this switch. Explicit dashboard actions retain their existing secure handoff. Turning retention off uses temporary panel partitions and forgets/revokes the directory session when the app exits.

The launcher opens the last accessible panel directly at startup. It overlaps the directory check with preparation of the panel's short-lived connection nonce; content still waits for authorization. Each panel's last page and scroll position are saved with its local account in encrypted session storage. They are restored only when the handoff confirms that the same verified session was reused. Fresh sign-ins and completed verification default to home for every role. Authentication and API pages are never restored as saved positions.

Native session-cookie changes notify the hosted panel to revalidate its session and refresh its server-rendered state. An already verified user leaves a stale sign-in page automatically. Fullscreen uses the complete native viewport; the hosted website also disables the wide-browser sideways offset so there is no extra left gutter.

**Ask to sign in again** supports 1, 7 or 30 days, defaulting to 30. Expired or revoked server sessions can require sign-in earlier. The interval is measured from the last central sign-in, rather than restarting whenever a panel opens. When due, the app presents an explicit verification/sign-in page. Explicit sign-out clears known panel partitions and revokes the native token.

**Settings > Advanced...** opens a separate modal settings window over the current workspace. It includes session retention, the default 30-day dashboard reauthentication interval, upload registration, local processing, and app security. Dashboard desktop tokens have a server-enforced 30-day lifetime. Signing out, account suspension or server revocation can end access sooner. Preferences and the encrypted directory token survive restarts when retention is enabled.

**App lock** is configured independently of all panel/dashboard accounts. Configure any combination of up to three app passkeys, an authenticator, a PIN of 6 to 12 digits and a password of at least eight characters. Unlocking offers only configured methods, in that priority order. It tries the preferred passkey once; cancellation leaves other methods available. Each method can unlock independently. Older password-plus-authenticator IPC calls retain their original combined behavior.

Passkeys use a short-lived localhost WebAuthn window with required user verification and cryptographic verification in the main process, so app unlock works offline. The listener binds only to loopback, validates its exact Host/Origin, accepts one bounded credential response with an unguessable per-ceremony path, and closes after completion/cancellation. Credential public keys are kept only in this Windows profile's encrypted app settings. Authenticator secrets and salted scrypt password/PIN hashes use the same encrypted file. Nothing syncs to panel or dashboard authentication. Hardware-dependent Windows Hello behavior needs device testing; the native integration check uses a virtual authenticator.

Adding, changing or removing security requires proof from an existing method. The last method cannot be removed individually; Disable app lock explicitly removes all after verification. A recovery code is issued on first configuration or password replacement and is shown only until dismissed. Save it outside the app. Recovery removes the app lock, without changing panel roles, sessions or accounts. Retry limits persist across restarts and apply across PIN, password and authenticator attempts. Authenticator counters cannot be replayed. Windows lock events invalidate in-flight unlocks.

App lock can run at startup and after 5, 15, 30 or 60 idle minutes (15 by default), or idle locking can be disabled. Windows lock/suspend also locks the app when an unlock method is configured. The main process rejects sensitive launcher IPC while locked and hides the panel view. Existing background transfers/processor work can continue; panel permissions still apply to their requests. Unlocking the local app does not grant a panel role or bypass panel MFA.

Settings and the authenticator secret use Electron's Windows secure storage; passwords use salted scrypt hashes. Recovery codes are stored only as hashes. Unlock retries are rate limited, and authenticator counters cannot be replayed. Atomic settings writes and session writes are serialized to avoid overlapping saves and session resurrection after logout. There is no plaintext storage fallback.

## Versioned API

All application endpoints use the neutral `/api/v1` prefix. The dashboard and selected panel supply their own origins. Credentials are scoped to the service and purpose below.

| Service | Method and path | Function |
| --- | --- | --- |
| Dashboard | `GET /api/v1/panels` | Discover panels for a signed-in browser or Windows account. |
| Dashboard | `POST /api/v1/connector/sync` | Reconcile an installation snapshot or report that the panel paused discovery. |
| Dashboard | `POST /api/v1/connector/enrollment` | Verify an approval and issue the installation credential. |
| Dashboard | `POST /api/v1/connector/handoffs` | Redeem a single-use, installation-bound handoff. |
| Dashboard | `POST /api/v1/connector/panels` | Check linked-panel availability, or return the scoped directory when `includePanels` is requested. |
| Dashboard | `POST, DELETE /api/v1/desktop/session` | Exchange a native code or revoke a desktop directory token. |
| Dashboard | `POST /api/v1/desktop/handoffs` | Issue an authorized panel handoff bound to the desktop session proof. |
| Panel | `GET /api/v1/web/start`, `GET /api/v1/web/complete` | Check the destination local session; explicit `mode=dashboard` and `action=link` retain dashboard handoffs. |
| Panel | `GET /api/v1/web/panels` | Check switch availability, or return the locally authenticated directory with `includePanels=1`. |
| Panel | `GET /api/v1/web/enrollment`, `GET /api/v1/connector/enrollment-proof` | Complete dashboard approval and validate the panel's canonical origin. |
| Panel | `GET, POST /api/v1/desktop/session` | Bind Electron's isolated browser partition to a panel session. |
| Panel | `GET /api/v1/capabilities`, `GET /api/v1/albums` | Discover authorized features and available upload destinations. |
| Panel | `POST /api/v1/uploads`, `GET, DELETE /api/v1/uploads/{jobId}` | Create or reopen a stable upload job, read its status, or cancel it. |
| Panel | `POST /api/v1/uploads/{jobId}/parts` | Grant a transfer for an exact job asset and part. |
| Panel | `POST /api/v1/uploads/{jobId}/completion`, `POST /api/v1/uploads/{jobId}/registration` | Verify stored bytes and register a media entry. |
| Panel | `POST, DELETE /api/v1/processor/devices` | Pair or revoke a processor device with an active local admin session. |
| Panel | `/api/v1/processor/{operation}` | Forward the existing processor operations to the selected orchestration backend. |

Directory tokens, connector keys, processor device credentials, local browser sessions, and upload grants have distinct lifetimes and scopes. A panel can suspend a local account immediately. Existing local browser sessions use that panel's normal session policy after a dashboard disconnect.

When a panel moves to a new address, an administrator approves reconnection from its new origin using its existing connector credential. The installation retains its membership and dashboard permissions. Desktop panel sessions are keyed by origin, so the launcher opens a new isolated session at the updated address.


## Upload ownership and editing

With **Register uploaded files** enabled, files selected through the desktop queue use resumable desktop jobs. Every queued item has Edit details, including items waiting behind another transfer. Details autosave to the panel independently of immutable file/part receipts. Registration copies the latest details into media in the same transaction. A single selected video opens its media editor after registration; a batch stays in the list and never automatically changes the selected panel.

With registration disabled, Add files and Add folder open the panel's existing browser uploader. The panel or configured backend orchestrator registers those files normally. Desktop registration never inventories storage or adopts uploads from a browser or another device. Desktop-owned objects use the reserved `desktop/` namespace, excluded from normal panel/worker discovery. Deploy the updated panel and external backend worker together when using an external worker.

Registered media can be edited in either mode with the panel's normal edit permission. Turning registration off while an existing desktop job is transferring does not delete its receipts or publish it without permission: its registration pauses until registration is enabled again and the job is retried. The setting determines the pipeline for new selections.

Switching panels keeps native transfers attached to their original account and origin. A hosted view with active browser uploads is retained in the background and reused after fresh authorization; idle hidden views are released after completion. The local app lock still prevents a retained view from becoming visible. A compact circular indicator tracks byte-weighted upload progress across the panel's pages, with a shortcut to its upload list. Remote panels receive only their own account's upload information.

Original filenames are sanitized once. Unique naming adds a random suffix when enabled. Each desktop job also has its own UUID directory, so identical names cannot overwrite another job even when random names are disabled. The persisted object key does not change when a job resumes.

Draft endpoints extend the existing resource:

- `PATCH /api/v1/uploads/{jobId}` saves allowed editorial fields against a revision.
- `POST /api/v1/uploads/{jobId}/editor` seals a registered draft before the regular editor takes over.
- `/admin/uploads/{jobId}` renders the panel's normal media form for an owned desktop job; existing encoded storage-upload routes remain unchanged.

The API checks the verified local session, MFA state, panel account binding, upload capability, connector state and job ownership. The same job row lock serializes editing and registration. Revision conflicts require an explicit reload; lost identical save responses can be retried safely. Late draft saves cannot overwrite changes made after handoff to the regular editor. Video encoding stays with a dedicated video processor.

## Packaging dependency security

The desktop lockfile pins patched ASAR, glob, minimatch and tar releases through pnpm overrides. Use `pnpm install --frozen-lockfile` before packaging so build tools receive those fixes too. The packaging script adds the ESM compatibility flag only to build subprocesses on Node 22 versions before 22.12; the supported development version remains Node 22.18 or newer.

Run `node --test desktop/test/*.test.cjs` from the repository root to check the native queue, local security and packaging compatibility. The packaging checks exercise ASAR creation, tar extraction with stripped paths and absolute glob exclusions in workspace paths containing braces.

## About

Nileframe Desktop 0.2.0 is developed and owned by **Nadith Dhanula**. The Advanced settings window includes version details and a portfolio link: https://www.nadith.pro.
