# Authentication refresh and shuffle continuity

Completing a verification challenge updates its database nonce without necessarily issuing a different session cookie. App Router preserves the root client provider across that redirect. The previous refresh boundary watched only `/sign-in`, leaving the cached verification-pending identity in place after `/verify-login` completed. That prevented favourites, admin capabilities and the header avatar from updating until a document reload.

The provider now revalidates its bound session resource when leaving any authentication flow, including verification, registration and setup. Once that read confirms an active session, it refreshes the server-rendered permission controls. Client state, including uploads, stays mounted. Permissions still come from the verified server session.

Shuffle keeps the current browser seed across authentication and history-owner changes. Selecting Shuffle again reuses that seed. Cache-control headers alone do not identify a reload: authentication redirects and normal navigations can carry them too. The existing before-paint reload handshake confirms a real browser refresh before rotating the order. Automatic recovery continues to preserve the order.

## Verification

- Regression tests reproduced stale verification-pending client state before the fix. They now verify immediate identity, avatar data, role capabilities and favourites for user, admin and superadmin accounts, including a favourites preload rejected while verification was pending.
- Shuffle tests cover login/logout, account changes, RSC refresh, repeated sort selection, ordinary no-cache navigation, confirmed document refresh and automatic recovery.
- A production Chromium fixture with a disposable Postgres database completed a real authenticator challenge without a new session cookie. The header avatar loaded, the admin menu appeared and the saved favourite rendered without a page refresh.
- The same fixture compared a twelve-item catalogue through logout, navigation and re-login: seed and order stayed identical. A real browser refresh changed both, and subsequent ordinary navigation preserved the new order.
- Production build, TypeScript and the focused authentication/shuffle regression suites pass. No live accounts, deployment configuration or cloud storage were changed during these checks.

These changes run in the panel website, including when hosted by the existing desktop app.
