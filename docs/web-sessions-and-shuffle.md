Web sessions expire after 15 minutes without user input by default. Profile →
Security → Web inactivity logout offers Disabled, 3, 5, 10, 15 and 30 minutes,
separately for each panel account. Disabled turns off inactivity expiry only.
It applies to existing browser sessions. Every browser session also has
a fixed three-day lifetime that activity, session polling and JWT rotation cannot
extend. Native desktop sessions retain their existing policy.

Each browser login gets a PostgreSQL session record. Ordinary page/API reads do
not renew it. Input updates are batched, with their elapsed age preserved, and
expiry is checked atomically before recording activity. Tabs sharing a session
share activity; other logins remain separate. Sign-out revokes the record so an
older in-flight cookie response cannot restore access. The tables initialize
under a migration lock, with RLS and public-role grants revoked. Database errors
fail closed. No new deployment environment values are required.

Each record also stores its idle deadline. Timeout changes and activity writes
serialize per account; increasing a preference extends only still-active records
and cannot reactivate an expired login.
Older intermediate timeout values move to the nearest supported shorter value
(for example, 20 becomes 15). Migration only shortens existing idle deadlines.

An expired authenticated document is concealed and replaced immediately, including
when returning from the back/forward cache. The server redirects private routes
to sign-in and reloads public routes anonymously. Authentication polling handles
session loss before publishing signed-out state, so it cannot stop the idle
watcher and leave protected content mounted. It does not wait for a sign-out
request or risk a late response clearing a subsequent login's cookie. Server
validation removes expired or invalidated records, making their cookies unusable.

Existing web JWTs have no reliable activity history, so deployment requires one
fresh browser sign-in. Legacy native desktop cookies remain supported.

The shuffle seed uses a persistent HttpOnly cookie, independently of sign-in.
Closing the browser, logout, navigation, resume recovery and refreshing a detail,
profile, search or administrative page preserve it. Existing session-only seed
cookies are renewed with the same value when a document is opened.
Opening an explicit shuffle feed also remembers that browser's selected sort,
so reopening the home page after logout does not silently select a different order.

The header's **Refresh shuffle** control and trusted F5/Ctrl+R/Cmd+R shortcuts
request rotation only on full/grid shuffle feeds. Keyboard-only
signals are consumed once; ordinary browser reload timing never creates a request.
Browser toolbar refreshes and automatic/restored reloads are not reliably
distinguishable by websites, so an ambiguous reload preserves the existing order.
