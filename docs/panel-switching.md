# Panel switching

Normal profile-menu switching opens `/panels` on the current panel. Its server-side connector resolves the verified local account's linked directory. Users do not need a dashboard browser session to list their panels.

Opening a destination uses its `/api/v1/web/start` entry point and checks that panel's local authentication. A verified session opens home. A missing, expired or inactive session opens that panel's sign-in. Pending verification opens its verification page. Transient authentication failures return 503 and do not silently discard sessions or start dashboard sign-in. Redirects use the panel's configured canonical origin and fixed local destinations.

The Windows navigation guard validates the destination against a fresh directory from the current panel's authenticated connector route. It checks the target's isolated Electron partition directly, preserves account-scoped page restoration and background uploads, and never obtains a dashboard handoff for this switch. A source account change, app lock, revoked membership or invalid destination cancels the operation.

Explicit actions originating in the dashboard use `mode=dashboard` to request the existing state-bound handoff. Explicit account linking uses `action=link`. These operations retain their existing verification and single-use redemption checks.

The focused route and native tests cover verified, expired, inactive, verification-pending, unavailable, unlinked, malformed and changed-session cases. Production Chromium checks use two HTTPS panels with separate disposable databases at mobile and desktop sizes. Native checks run the actual Electron navigation guard in a disposable encrypted profile. Physical phones, Windows Hello hardware and live deployments require separate device/deployment verification.
