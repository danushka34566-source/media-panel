# Profile and account security

The profile uses separate account, security, connections and browsing sections. Names and a profile photo are edited together. Password, username, email, Google connections and verification methods use individual dialogs. Passkeys, authenticator and mobile setup are separate from the two-factor toggle.

## Verification policy

All account security changes require a fully signed-in, verified, active panel session. An additional identity check is required only when two-factor authentication is enabled **and** at least one configured verification method is usable for that account. A legacy Google-only account with no usable method can still add a password or set up a method. A provider delivery failure does not make a configured method unavailable or waive verification.

The available methods are this panel hostname's passkeys, an enabled authenticator with its secret, verified email with Resend configured, and verified mobile with SMS configured. The selector hides unconfigured methods. Passkey is preferred, followed by authenticator, email and SMS. Selecting email or SMS sends its code immediately. Normal sign-in rules are unchanged.

With no extra check required, the server issues a short-lived authorization grant using the active session. The browser cannot choose to skip verification. Enabling two-factor authentication requires a configured verification method. Removing the final usable factor while two-factor authentication is on is blocked; disable two-factor authentication or add another method first. The final direct sign-in method cannot be disconnected either.

## Server protections

- `/api/v1/account/security` reads safe account state and performs authorized changes. Its `/verification` resource starts and completes identity checks. Mutations enforce the canonical origin and reject cross-site requests.
- Five-minute grants are bound to the account, browser cookie, origin and exact requested change. A successful mutation consumes its grant. Account security changes invalidate outstanding grants. The current account and policy are re-read while holding the user row lock.
- Verification codes use keyed hashes, five attempts and per-account request limits. Email and SMS resend cooldowns survive switching methods. Pending setup secrets are encrypted using a key derived from the existing authentication secret.
- New email, mobile and authenticator settings remain pending until the new destination or authenticator is verified. A replacement does not remove the active method first. Confirmation uses the server's stored destination, not a replacement supplied by the browser.
- Reads and writes within a security transaction share its database client. Passkey registration, rename and removal participate in the same authorization transaction.
- Existing profile mutation server actions cannot bypass the new checks. Explicit Google account linking consumes a profile grant and verifies the signed account-link intent; it does not start a second sign-in verification after that flow.
- Private verification tables enable row-level security and revoke browser-role access. Profile responses omit authenticator secrets, replay counters, login verification nonces and Google subject identifiers. The newly generated authenticator setup key is returned only in its authorized setup dialog.

## Deployment

The existing database and `AUTH_SECRET` are used. Private tables are created through the lazy, advisory-lock-protected initializer. No new environment variable, dashboard deployment or desktop installer is required for the profile page. Keep the authentication secret stable across application instances.

Tests use disposable databases, mocked delivery and virtual browser authenticators. They do not send messages to real accounts or enroll physical devices. Production provider delivery and physical authenticator compatibility require their respective deployment and device configuration.

## Validation

- The profile security, existing passkey and authentication regression suites pass: 84 tests. They cover grant scope, expiry, single consumption, competing mutations, account suspension, stale policy, delivery failure, cooldowns, attempt limits, pending destinations and secrets, factor removal and private-table access. Profile transaction tests reject use of a second database client.
- The production build and scoped ESLint check pass.
- Production Chromium checks at 320, 390 and 1440 pixels cover dialog alignment and horizontal overflow; direct password saves with two-factor authentication off; enabling two-factor authentication; required identity verification with it on; username changes; staged email, mobile and authenticator setup; real WebAuthn registration and profile verification with a virtual authenticator; and Google-only accounts with no configured verification method. Cross-site mutation requests are rejected and profile responses omit private account secrets.
