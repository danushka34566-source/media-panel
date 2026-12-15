# Upload activity and search audit

Desktop version: 0.2.1. Dashboard remains a separate repository.

The website and desktop previously displayed separate, local-only upload lists. A verified, upload-capable panel account can now read its shared activity at `/api/v1/uploads/activity`. Browser uploads report progress independently of the transfer pipeline; failures retry without failing the file upload. Native progress annotates existing jobs owned by that same local panel account. The list follows worker registration through copied/renamed storage URLs and follows the media record's video processing status.

The signing response also supplies the canonical object URL from server configuration. Browser uploaders use it after the existing transfer, with compatibility for older responses. This avoids invalid completed-file URLs when browser storage configuration is unavailable. Existing root storage-key reports are resolved against the configured storage base; malformed URLs fail validation without throwing.

The activity view shows up to 300 recent entries from the last 30 days. Desktop discovery uses connected panel sessions; it does not create sessions or sign into other accounts. Panel, origin and local-account bindings remain separate. Expired sessions and removed access clear remote activity; transient network failures retain a labelled snapshot. Clearing activity does not delete media.

Desktop registration still applies only to files selected through the native uploader. With registration off, the app opens the existing website uploader. Website transfers and remote jobs never gain native retry, registration or cancellation controls. Video processing remains with the existing processing workers.

Search fixes cover:

- Case-sensitive storage paths across command results, gallery pagination, shuffle, counts and adjacent media.
- Literal percent, underscore and backslash searches with parameterized SQL.
- Exact selected content types, rather than serialized-array substring matching.
- All-term matching for category, studio, performer and content-type shortcuts, including reversed word order.
- Camera and lens route normalization matching the application normalizer, including punctuation and missing lens makes.
- Refreshing long-lived filter metadata when search opens after its freshness window or after local admin updates.
- Resetting the result-list scroll position for a new or cleared query while retaining pagination position.
- Favorites and Recents icons inside their existing labels, preserving row padding, section spacing and Recents availability rules.

Validation uses disposable databases, profiles, local storage/provider fixtures and a real Electron main process. It covers registration on/off, uploads continuing across panel switches, source/account isolation, remote action restrictions, role revocation, registration reconciliation, literal search SQL, pagination and Back restoration. Existing fonts, authentication flows, profile tabs and worker ownership are retained. Real cloud-provider traffic, physical mobile devices and installation over the user's app are outside these local checks.

Results: 206 targeted web/server tests across 23 suites and 41 native tests pass. The production build passes. The production browser fixture verifies a real upload during an activity outage, reload persistence, browser/native registration and video readiness, all 105 paginated search results, and unchanged shortcut padding at 390px and 1440px. The Windows 0.2.1 installer was built and its packaged main process, upload queue, activity module, launcher and preloads were compared with source.
