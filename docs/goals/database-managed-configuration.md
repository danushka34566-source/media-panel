# Database-managed configuration goal

Requested scope: built-in group protection and media availability, followed by
database-backed first-run setup and configuration with a single required database URL.

- [x] Lock built-in group identities/names and prevent removal in both UI and server validation.
- [x] Allow independent photo/video availability for all groups, retaining existing selections as defaults.
- [x] Apply availability to browsing, editor fields and pagination without deleting stored metadata.
- [x] Inventory every existing application setting and integration; classify runtime/build behavior.
- [x] Add protected database configuration, masked secrets, validation and legacy migration.
- [x] Bootstrap with only the database URL; preserve existing auth secrets and generate missing secrets securely.
- [x] Extend verified first-run setup to configure the panel and integrations; expose ongoing configuration controls.
- [x] Configure email/Resend, Google, SMS, storage and other integrations within the panel.
- [x] Load build-dependent values from the database during normal build commands and Docker builds.
- [x] Display pending rebuild/redeployment changes while applying runtime settings without unnecessary rebuilds.
- [x] Verify fresh/legacy installs, permissions, auth/approval, uploads, sync, processing, responsive UI and builds.
- [x] Publish scoped changes, verify remote commits and clean up disposable test processes/caches.

Preserve the completed sign-in redesign and registration approval flows. Keep the
dashboard repository separate, never migrate or modify live user data during tests,
and use disposable local fixtures for runtime validation.

Additional request: transition both production and development databases.
Both explicit migrations committed on 2026-12-17, retaining their own auth secrets
and verifying unchanged account/media counts. Database fingerprints:
development `f9aaf79000b6`, production `245d303cc29c`. This is a configuration
data migration; it does not mean the new application has been deployed.

Verification: 163 suites / 1,208 tests passed. A production Next.js build passed
against a disposable PostgreSQL fixture. Real browser checks covered fresh
database-only bootstrap, runtime OTP owner creation, protected onboarding,
provider changes without restart, secret redaction, group scope/metadata
preservation, email signup/verification/approval, regular-user access denial,
and 320/390/1440-pixel light/dark layouts. Provider delivery used a local fake
service; no real emails or SMS were sent. Browser JavaScript contained no fixture
auth secret. Docker wiring was reviewed; Docker is unavailable on this machine,
so no local container image build was performed.
Scoped ESLint reported zero errors; formatting/style warnings remain. Fixture
servers and browsers were stopped and their fetch cache was quarantined locally.
