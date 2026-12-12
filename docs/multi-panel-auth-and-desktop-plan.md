# Nileframe multi-panel access and Windows app implementation plan

This document records the original design proposals. See the [current setup and API guide](../desktop/README.md) and [local verification results](./connected-access-verification.md).

## Outcome

One sign-in gives a user a list of the Media Panel installations they can access. They can open a panel from the central dashboard, switch panels from inside any connected website, or use the same picker in the Windows app. On Windows, users with upload permission can also prepare files locally, upload them directly to the selected panel's storage, and register them in that panel's catalog.

The topology is a federation with a shared identity and directory service. Each panel remains independently hosted. The browser or desktop app connects directly to the selected panel, and the panel makes the final authorization decision. That allows panels on different domains, hosts, and storage providers to share a sign-in flow.

## Components and ownership

| Component | Responsibility |
| --- | --- |
| **Nileframe Dashboard** | Account sign-in, enrolled installations, invitations, approved access, My Panels, and directory audit history. Host this as a separate Next.js app backed by its own database and a standards-compliant OpenID Connect provider. |
| **Media Panel connector** | An opt-in integration in the existing Next.js app. It enrolls the installation, links central identities to local users, publishes membership changes, and exposes the panel's supported desktop capabilities. |
| **Each Media Panel** | Local roles, account status, media, private content, tags, albums, favorites, storage settings, and all authorization for reads and writes. Existing local login and workers remain supported during rollout. |
| **Windows app** | An Electron shell with a trusted local launcher and upload queue. Each hosted panel opens in its own sandboxed browser session. The app selects local files, prepares assets, and communicates with the selected panel through versioned APIs. |

The dashboard stores identity, directory metadata, and access relationships. Media and media credentials stay with their installation. A directory administrator can operate the directory and manage invitations, but granting a local panel role remains an action approved by that panel.

```mermaid
flowchart LR
    W[Windows app] --> D[Nileframe Dashboard]
    B[Web browser] --> D
    A[Media Panel A] -->|Enrollment and membership events| D
    C[Media Panel B] -->|Enrollment and membership events| D
    D -->|Approved panel list and sign-in handoff| W
    D -->|Approved panel list and sign-in handoff| B
    W -->|Direct panel access| A
    W -->|Direct panel access| C
    B -->|Direct panel access| A
    B -->|Direct panel access| C
    W -->|Scoped uploads| S[Selected panel storage]
```

## Panel enrollment

1. A local panel owner opens **Settings → Nileframe Access → Connect installation** and confirms the panel's canonical HTTPS origin. Separate production, staging, and test deployments receive separate installation IDs.
2. The panel creates a registration request tied to that installation and redirects the owner to the dashboard with a short-lived, single-use code bound to the request. The owner signs in and confirms the panel name and origin.
3. The connector and directory complete a proof-of-control exchange bound to the installation ID and canonical origin. Prefer an outbound connection initiated by the panel. When public reachability or custom domain verification is needed, verify a DNS challenge or a tightly scoped HTTPS challenge at the exact origin. Reject unexpected redirects during verification.
4. The dashboard records the approved installation and issues a connector credential scoped to it. Keep connector credentials in the panel's server-side configuration, support rotation and revocation, and never share one credential across installations. Record the panel's supported API version and last successful contact separately from its access grants.
5. The owner can rename or disconnect the installation. A domain change requires fresh proof and updates the same installation record after approval. An unverified domain never replaces an existing destination.

For private installations, support invitations or a local pairing flow that keeps their origins out of the public directory. The client must already be able to reach a private panel over its network or VPN. Directory enrollment does not create a tunnel or make an internal panel public.

## Users, invitations, and linking

Keep separate records for a central identity, a directory membership, and a local panel user. Key a linked identity by OpenID Connect issuer and subject. Associate it with the existing local user ID so the user's role, favorites, and audit history follow that account. Email can identify an invite recipient, but matching email alone must never link or merge existing accounts. [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html)

| Scenario | Flow |
| --- | --- |
| Existing panel user | Sign in locally and choose **Link Nileframe account**, or start from a dashboard invitation and prove control of the existing local account. The panel validates both sessions and then links the accounts. |
| New user registers on a panel | The panel creates or invites the user under its current signup policy. It offers **Enable access in Nileframe** after the user is verified and has accepted the link. The dashboard shows the installation once the panel confirms an active membership. |
| Panel admin invites a central user | Create a scoped invitation for that installation with an expiration and a proposed local role. On acceptance, link an existing local account or explicitly provision a local account under the panel's rules. The panel confirms the final role. |
| An account belongs to several panels | Show all approved memberships in My Panels. The same central identity can be an administrator on one installation and a viewer on another. |
| Panel suspends or removes a user | The panel blocks local access immediately, invalidates affected sessions according to its session policy, and sends a versioned revocation event. The directory removes the tile when it receives that event. |

Only opted-in panels publish the minimum fields needed for discovery and access status. Do not sync passwords, TOTP seeds, OAuth refresh tokens from local providers, or the full local user table. Onboard existing users through linking and invitations. Keep bulk invites opt-in and auditable.

An enrolled panel can also offer **Continue with Nileframe** during signup. After the user creates or signs in to their central account, the panel finishes its own registration and approval checks, creates the local account link, and publishes the membership automatically. The user completes one signup flow and the panel appears in My Panels after approval.

## Sign-in and switching

### Dashboard and hosted panels

- The dashboard shows **My Panels** after sign-in. Pending invitations and unavailable installations have their own states.
- Connected websites add **Switch panel** in the profile menu. Load the member's approved list on demand or open My Panels if no directory session is available. Do not put the directory on the critical path for existing Grid, detail, or admin requests.
- Opening a destination is a top-level navigation to the exact verified origin. On first use, the destination completes an authorization-code flow and creates its own session after validating the identity link and local account status. An existing directory session can make the handoff silent when the provider and panel policy permit it. A panel can require its own second factor or recent authentication for privileged actions.
- Return destinations use approved internal routes on the target installation. Saved panel names or deep links do not grant access by themselves.

### Windows app first run

1. Install the signed app and select **Sign in**. The app opens the system browser with the authorization-code flow and PKCE, then receives the callback through a registered secure redirect or a loopback listener. No user-entered directory URL is required for the standard installer. [OAuth for native apps](https://www.rfc-editor.org/rfc/rfc8252.html)
2. Fetch approved panels and show a picker, or open the single panel automatically. With zero memberships, show pending invitations and a **Connect an existing panel** setup path. Users without local admin access can ask the panel owner for an invitation.
3. For the selected installation, obtain a panel-specific authorization grant through the connector and create the hosted view's local web session using the panel's same-origin authentication flow. Keep API authorization for the desktop queue separate from the WebContents session.
4. Isolate cookies and storage per installation and account. Load hosted content with context isolation, sandboxing, and Node integration disabled. File pickers, queue controls, and shell IPC stay in the trusted local renderer. Re-check the selected installation and capability in the native process for every privileged command. [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security/)

Use separate OAuth clients for the dashboard web app, the Windows app, and panel web callbacks. The directory login is used for discovery. Access tokens granted to a panel are scoped to that panel and cannot be used on a different one. For each token or handoff, validate the issuer, intended recipient, expiry, and session binding. Use exact registered redirect destinations and short-lived, single-use authorization codes. Keep bearer and refresh tokens out of URLs and away from hosted web content. Store refresh tokens in OS-protected storage or the server session. Define independent **Sign out of this panel** and **Sign out of Nileframe and clear this device** flows. [OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700.html)

## Proposed records and interfaces

The names below are proposed contracts, not current routes.

| Owner | Record | Key fields |
| --- | --- | --- |
| Directory | Identity | Stable user ID, provider issuer and subject, verified contact, account status. |
| Directory | Installation | Installation ID, canonical origin, name, enrollment state, connector key reference, API versions, last contact. |
| Directory | Membership | Installation ID, identity ID, link status, optional role label, revision, change time. Role labels are display-only. |
| Directory | Invitation and audit | Installation, recipient, inviter, expiry, claimed/revoked state, actor, event type, correlation ID. |
| Panel | External identity link | Issuer and subject, local user ID, state, linked time, last approved policy version. |
| Panel | Membership event outbox | Event ID, installation ID, member ID, revision, event type, retry state. |
| Panel and desktop | Upload job | Scoped job ID, installation and uploader IDs, object keys, multipart IDs, idempotency key, state. Keep local file paths only on the device. |

| Interface | Purpose |
| --- | --- |
| Directory `GET /api/v1/me/panels` | Return only active memberships for the authenticated user, plus separately labeled pending invites when appropriate. |
| Directory `POST /api/v1/installations/enroll` and `POST /api/v1/membership-events` | Enroll an installation and accept authenticated, idempotent membership updates with revisions. |
| Panel `GET /api/desktop/v1/capabilities` | Report supported protocol versions, permitted operations, storage upload mode, limits, and a processing profile for the authorized actor. |
| Panel `POST /api/desktop/v1/uploads` and job-scoped part/finalize routes | Allocate object keys, issue time-limited upload grants, resume multipart work, and confirm uploaded assets. |
| Panel `POST /api/desktop/v1/registrations` | Validate a finalized job, register media and derivatives, return a stable media ID, and enqueue necessary cache invalidation or follow-up work. |

Use one installation credential per connector, and restrict it to its enrollment and membership operations. Reconcile membership periodically using signed revisions in addition to delivering events. Duplicate or out-of-order messages must never reactivate a revoked membership. Every request to a panel still checks the local user identity, account status, role, and relevant asset scope. Unavailable directory services can prevent new discovery or sign-in. Existing local sessions and the normal website should continue under the panel's existing session policy.

## Desktop upload and registration

The current repository already has authenticated presigned upload routes for Drive and R2, and an automation registration endpoint that uses an automation authorization check. Reuse the underlying storage and registration logic through a user-authorized desktop API. Keep existing automation credentials scoped to automation.

1. **Queue the files.** Choose the panel once for the job, then set album, tags, visibility, and optional metadata. Persist the queue locally with its installation and account IDs. Switching panels never moves queued jobs.
2. **Prepare local assets.** Read metadata and, where the panel's negotiated profile permits, use local FFmpeg/ffprobe to generate compatible media, posters, and previews. Bound CPU, disk, and concurrent jobs. Keep the original until the panel confirms registration.
3. **Authorize in the panel and upload to storage.** The panel allocates exact keys and returns short-lived grants to the chosen storage backend. Windows streams files directly to Drive or R2. Resume supported multipart uploads without restarting completed parts. Renew expired grants only after checking current permissions.
4. **Finalize and register.** The panel verifies object ownership, expected assets, size and checksum where supported, processing compatibility, and the user's ability to publish. It writes the catalog and relationships once per idempotency key and returns the media ID. Use an atomic state transition and durable follow-up work for cache invalidation so retries cannot create duplicate cards or register an incomplete upload.
5. **Show the outcome.** Display distinct local preparation, transfer, finalization, and registration states. Interrupted jobs can resume after app restart. Make worker-dependent modes explicit when a panel requires additional server processing. Clean up abandoned multipart uploads and orphaned unregistered assets under a scoped retention policy.

When local output satisfies the panel's negotiated profile, desktop registration completes without waiting for a worker to scan the bucket. The panel is still the authority that writes the catalog and confirms publication.

## Delivery sequence and verification

1. **Directory and two test installations.** Stand up the separate dashboard, enroll two panels on different HTTPS origins, and prove that different roles and revoked memberships do not cross installations. Verify domain changes, duplicate enrollment, and directory restarts.
2. **Web access and migration.** Add invitations, linking from existing panel accounts, signup integration, My Panels, and the in-panel switcher. Test a user with zero, one, and several memberships, including a panel running older connector code. Exercise suspended users, stale sessions, replayed invitations, and a directory outage while existing sessions are active.
3. **Windows launcher.** Verify signed install and updates, account and panel switching, isolated sessions, browser sign-in, correct deep-link handling, and a private/VPN-only panel. Confirm the existing gallery, details, favorites, and supported admin tools behave the same in the hosted view.
4. **Desktop upload and register.** Test first with one panel, then with both Drive and R2. Exercise large media, expired grants, loss of network, restart during multipart transfer, duplicate finalize calls, role revocation mid-job, and an account switch. Confirm that a valid job produces one catalog entry with working playback and related preview assets.
5. **Operations and rollout.** Add backups, connector and identity key rotation, revocation handling, audit review, registration reconciliation, and dashboard health monitoring. Use per-panel opt-in so the connector can be disabled while existing local sign-in, website uploads, and worker workflows remain available.

## Decisions before implementation

- Pick the directory domain and identity provider. Reuse a standards-compliant provider for authentication and keep the dashboard focused on enrollment, invitations, and panel access.
- Decide which panel owners may provision local accounts from invitations and which installations require local MFA for administrative actions.
- Define the first desktop processing profile and the server fallback for unsupported inputs before enabling worker-independent registration.
