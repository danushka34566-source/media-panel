# Desktop upload ownership audit

## Implemented paths

- Registration on: native desktop selections only; per-file draft editing during queued/active transfers; one-media registration per job; automatic editor for one selected video, manual per-item navigation for a batch.
- Registration off: the existing panel browser input and upload/worker registration pipeline. Completed media remain editable in either mode.
- Native and browser uploads survive panel switching. Native jobs retain subject, origin and local account binding; only hosted views with active browser transfers are kept. Background views are released after completion. Reopening a retained view still requires a fresh directory grant and matching local account.
- Browser views receive a narrow progress bridge. Launcher settings, local file paths, directory credentials and other panels' job details are not exposed. The app lock is checked again after cached-view authorization, before visibility changes.
- Desktop object keys are generated once and persisted. UUID directories prevent collisions with random naming either on or off. File size/mtime checks and immutable requests preserve multipart resume behavior.
- Draft updates whitelist editorial fields and use revisions. Registration takes the same row lock and reads the current details. Updates immediately after registration touch editorial columns and albums only. Generated cover/preview URLs are retained unless that exact override was edited; playback overrides are exposed after the dedicated processor is ready. Handoff seals drafts against late writes; video processor metadata is preserved.
- Desktop-owned storage keys are excluded from normal worker discovery and the panel's unregistered-upload list. Normal website uploads keep their existing discovery path.

## Validation

- Production Next.js build and TypeScript passed.
- Eight Postgres-engine integration tests cover edits before/after registration, idempotent registration/retries, revision conflicts, sealed editor handoff, ownership/revocation, cancelled jobs, connector suspension filename isolation with random naming on/off, older-client dotted titles, and long storage URLs on older schemas. Tests run against a disposable PGlite database using actual SQL transactions.
- Component tests cover coalesced autosaves, in-flight save/handoff ordering, batch editor behavior, invalid fields and the local registration gate. Aggregate progress tests cover byte weighting, historical batches and completion visibility.
- Native Node tests cover interrupted multipart resume, revoked/replaced account connections, queued batch editing, folder selections, single-item automatic navigation, and a lost completion response followed by removal of the local original. The backend worker regression suite passes its registration survival, duplicate-prevention and multipart cases.
- A real Windows Electron run with a disposable encrypted profile and local fixture panels verified both modes, browser-request survival and view reuse across panel switches, native transfer/registration ownership while another panel remains selected, per-item queued editing, single-video automatic editing, registered editing with registration disabled, scoped progress and locking during cached-view authorization.
- The same Electron checks passed against the packaged ASAR. Its main process, queue, preload and packaging files match the checked-in sources, with the configured dashboard origin and no environment files included. All 22 native and packaging tests passed. The panel production dependency audit and the full desktop dependency audit reported zero advisories after pinning patched build tools; this is a point-in-time audit, not a guarantee about future advisories.
- Chromium against the production panel and a disposable Postgres fixture verified the real shared media form, autosaves before/after registration, manual batch handoff, automatic single-media handoff, draft sealing, no horizontal overflow at mobile/desktop widths and progress surviving navigation. No real email or SMS was delivered. Verification title/OTP centering was measured at 320/390/1440px, with no horizontal overflow; inverse-theme method buttons, current-method reselection and persistent Sign out were also checked. A separate production fixture confirmed that auth revalidation failures preserve a confirmed login and initial failures expose retry instead of embedded credentials.

## Deployment scope

Update the external backend worker as well as the panel when an external worker is configured, so the reserved desktop namespace is honored throughout discovery. Local fixture checks do not verify live cloud-provider delivery, live deployments, installer wizard clicks or long-duration network failures. The Windows installer is rebuilt from the audited desktop sources; unpacked ASAR files are compared to those sources. No live service settings or user accounts were changed during validation.
