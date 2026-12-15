# Panel passkeys

Each active user can add, rename and remove up to three passkeys from Profile. A passkey performs a complete sign-in without a password or OTP; the device must verify the user through its screen lock, fingerprint, face or equivalent authenticator protection. Existing password, Google and verification flows remain available.

The panel uses SimpleWebAuthn 14.2 through a custom Auth.js credentials handoff. Public credentials are not accepted by that provider directly: only a successful server-side WebAuthn verification can create its single-use, request-local identity proof. No Auth.js WebAuthn adapter is required.

## Configuration and storage

The existing canonical `AUTH_URL`, `NEXTAUTH_URL` or application base URL supplies the exact origin and relying-party hostname. Production requires HTTPS; localhost HTTP is allowed for development. Credentials remain tied to their registered hostname. Moving domains requires registering new passkeys. No new environment variable is needed.

The lazy, advisory-lock-protected migration creates three private tables: `auth_passkeys`, `auth_passkey_challenges` and `auth_passkey_limits`. Row-level security and explicit revocation from PUBLIC and Supabase browser roles prevent direct browser/database API access. The existing server database account performs these operations. Profile registration, rename and removal require a scoped account-security grant and share its transaction and owning-user lock. Registration also requires cryptographic verification before inserting the credential. Unique numbered slots and a database CHECK enforce the three-key limit even for concurrent registration requests. See [profile security](profile-security.md) for the two-factor verification policy.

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

## Sign-in handoff and verification preference

The main sign-in page keeps an explicit passkey button alongside Google, below the password/email form. It performs no automatic WebAuthn request or passkey detection. Unsupported devices receive an explanation only after selecting the button.

When the existing sign-in policy requires verification, registered passkeys for this panel take priority. The verification flow tries once, then quietly falls back to the authenticator app or email after cancellation/unavailability. A manual passkey option remains under the other verification methods. Password sign-in discovers registered keys only after validating the password and confirming verification is required; it does not send an email code before that first passkey attempt. The server action preserves its previous string responses and can return structured challenge metadata for this additional preference. Resend requests do not restart the automatic attempt.

Google retains its existing account-level 2FA behavior: accounts without 2FA proceed without an added challenge. Password/email sign-in retains its configured verification requirement. A pending session remains bound to its account; inline password/email verification also checks the entered account against the verified credential before issuing a session. Other accounts cannot substitute their own key.

Successful top-level passkey sign-in now makes one fresh document navigation to home after the HTTP response installs the session cookie. It avoids simultaneous client-router replace/refresh and account-cache redirects against a prefetched anonymous page. Embedded sign-in retains the mounted page and refreshes its session resource. A document navigation preserves shuffle; it is not an explicit browser reload. The originally reported mobile 404 was not reproduced in the local baseline, so this change removes the observed navigation race without claiming a confirmed cause for that report.

Google sign-in, setup and linking explicitly request `prompt=select_account`. The callback origin and account/link authorization remain unchanged. Browsers control whether automatic verification can open a native passkey prompt; refusal or a gesture requirement follows the same fallback path.

The follow-up production mobile fixture verifies four consecutive manual sign-ins against a twelve-item saved-shuffle feed, including the first login, with no background passkey requests and no shuffle rotation. It also completes real password-plus-passkey verification, automatically completes a pending session, simulates refusal and manually retries from the method selector. The actual Google server action's outgoing authorization URL includes account selection and the fixture's callback origin; the browser request is intercepted before any external account interaction. The Windows Electron fixture passes manual login and automatic pending verification with virtual authenticators. The production build and 86 focused UI, account-binding, Google and existing authentication regressions pass.

The verification selector lists only configured methods, ordered Passkey, Authenticator app, Email and Mobile (SMS). Unconfigured methods are hidden, and the other-methods link appears only when multiple options exist. Password verification retains known passkey availability through fallback and resend responses, so an existing key remains selectable after switching to email.

Verification pages use the passkey controller directly and do not render a separate “Continue with passkey” button. A configured passkey is the selected default, with passkey-specific status in place of OTP fields. The method selector starts manual retries. Cancellation falls back to authenticator or email. The independent manual passkey button remains on the main sign-in page.
