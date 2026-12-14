# Panel passkeys

Each active user can add, rename and remove up to three passkeys from Profile. A passkey performs a complete sign-in without a password or OTP; the device must verify the user through its screen lock, fingerprint, face or equivalent authenticator protection. Existing password, Google and verification flows remain available.

The panel uses SimpleWebAuthn 14.2 through a custom Auth.js credentials handoff. Public credentials are not accepted by that provider directly: only a successful server-side WebAuthn verification can create its single-use, request-local identity proof. No Auth.js WebAuthn adapter is required.

## Configuration and storage

The existing canonical `AUTH_URL`, `NEXTAUTH_URL` or application base URL supplies the exact origin and relying-party hostname. Production requires HTTPS; localhost HTTP is allowed for development. Credentials remain tied to their registered hostname. Moving domains requires registering new passkeys. No new environment variable is needed.

The lazy, advisory-lock-protected migration creates three private tables: `auth_passkeys`, `auth_passkey_challenges` and `auth_passkey_limits`. Row-level security and explicit revocation from PUBLIC and Supabase browser roles prevent direct browser/database API access. The existing server database account performs these operations. Registration locks the owning user row only after cryptographic verification. Unique numbered slots and a database CHECK enforce the three-key limit even for concurrent registration requests.

Only public keys, credential identifiers, signature counters and device descriptors are stored. Private keys stay with the authenticator. Dashboard synchronization sends only the `Passkey` method label after the dashboard advertises support; older dashboards receive their existing method vocabulary. Credentials and keys are never exported through membership synchronization.

## Protocol protections

- Same-origin mutations, bounded JSON, schema validation and private/no-store responses.
- Random HttpOnly browser binding; Secure, Strict and __Host scope on HTTPS.
- Five-minute, single-use challenges bound to browser, purpose, origin, relying party and account where applicable.
- Resident credentials and user verification required for registration and authentication; cross-origin embedded ceremonies rejected.
- Signature, challenge, origin, relying-party ID, opaque user handle and counter verification. Synced credentials with zero counters still require fresh challenges.
- Active-account and credential ownership rechecks under locks; removed credentials cannot create a new session.
- Authenticated or verification-pending sessions cannot switch accounts through a different user's passkey.
- Twenty ceremony requests per minute per browser binding, with a retry response. This does not replace deployment-level abuse controls.

## Verification

Database tests exercise concurrent registration, constraints, challenge replay/expiry/binding, account isolation, revocation, counters, rate limits and Supabase-style default grants. Connector tests check negotiated metadata compatibility and no key export. Authentication regressions reject a direct credentials callback without the server-local proof.

Production Chromium fixtures use real WebAuthn cryptography with disposable virtual authenticators and a disposable database. They cover all three user roles, registration, the cap, rename/removal, cross-account management, a forged signature, a correctly signed assertion with user verification cleared, browser binding and successful passwordless sign-in. The ordinary password path still requests its configured authenticator code. Profile layout is checked at 320, 390 and 1440 pixels.

These checks use simulated authenticators, not a user's Windows Hello hardware, phone or biometric enrollment. Physical device compatibility remains dependent on the installed browser, operating system and authenticator.

## Windows desktop compatibility

Electron's `select-webauthn-account` event needs an explicit handler for discoverable credentials. Without it, some authenticators cancel even when only one account matches. The app now accepts a single matching credential or offers an operating-system account menu for multiple matches. The handler is limited to the active panel's main frame, configured origin and relying-party hostname. It rechecks that context after selection, cancels on navigation/lock/panel changes, and always settles the native callback. Generic permission denial remains in place.

Eleven handler regressions cover idempotent installation, one/multiple accounts, unlisted choices, wrong origin/relying party, missing frames, cancellation, failures and changed context. A real sandboxed Windows Electron view with the shipped panel preload registers a virtual passkey, signs in without OTP, and completes a verification-pending session with that passkey. This native handler requires an updated desktop installation; the panel UI and protocol changes require deploying the updated panel. Dashboard metadata support is a separate compatible deployment.
