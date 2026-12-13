# Authentication, panel switching and header audit

The pending requests covered verification styling, immediate email/SMS delivery, independent button feedback, OTP spacing, an in-panel panel directory, the avatar outline, and header scroll/spacing behavior.

## Changes

- Verification and password recovery share the existing cardless sign-in layout, Nileframe logo, heading font and neutral colors. Method selection uses compact shadcn ToggleGroup options. Email/SMS selection dispatches the existing authenticated action immediately; authenticator selection stays local. Initial pending email verification requests a code once, including under React StrictMode.
- Auth buttons identify their own submitter through FormData. Only the submitted button animates; its spinner replaces its leading icon. Other controls are disabled during the request. The icon is a direct SVG inside the button, avoiding the old nested 12px spinner container with a forced 16px SVG.
- OTP inputs use shadcn InputOTP with two three-digit groups and an in-flow separator with 12px gaps on both sides. The previous absolute separator overlapped the narrow inter-group gap. Resend cooldowns and failed delivery preserve the currently usable code.
- `/panels` lists the verified local user's linked panels inside Media Panel. The existing connector panels endpoint accepts optional `includePanels`; its original boolean response remains compatible. The dashboard resolves the connector's local member to a verified directory identity, then applies the same membership, unlink, suspension and availability rules to every returned panel. The browser receives only ID, name, origin, role and current-panel status. Destination URLs are validated HTTPS origins.
- Web Open links enter the destination's existing `/api/v1/web/start` handoff with state binding and destination-local authorization. The native app intercepts that same entry point, refreshes its directory and performs the existing isolated native exchange. It coalesces overlapping navigation events and never loads an arbitrary cross-origin page.
- The avatar border was explicitly hidden by a CSS rule on focus and expanded state. That rule is removed; avatar readiness still controls its initial appearance.
- Header direction changes previously reacted to any fractional reversal, and `focus-within` kept a clicked control's header visible after closing its menu. Direction changes now accumulate 12px from the turning point. Browser bottom clamping, viewport resizing and known media restoration/grid layout adjustments preserve direction. Keyboard-visible focus and open menus can reveal the header. Pointer focus alone cannot. Downward scrolling avoids document layout reads.
- Header controls keep their width and the title truncates within its remaining space, with 12px separation on mobile and 16px on larger screens.

## Validation

- Media Panel: 93 focused Jest checks covering auth, MFA, navigation, connector configuration, destination validation, code delivery/cooldowns, submitter feedback and header direction behavior; standalone TypeScript check passed.
- Dashboard: production build; 14 runtime checks and five local PostgreSQL-compatible integration scenarios. Directory assertions include unverified identities, wrong connector credentials, unknown local IDs, suspended accounts, manual unlink, disabled local members, local role changes, untrusted installations and the backward-compatible response.
- Desktop: eight Node checks for upload recovery/access isolation and strict switch-entry URL recognition; native JavaScript syntax check.

The directory extension must be deployed to the dashboard together with the panel update. Older dashboards still answer the header's boolean check; the new list page reports temporary unavailability if the directory payload is missing. Listing panels never grants access, and the destination repeats authorization during the handoff. No live deployments or real email/SMS deliveries were used for these checks.

## Desktop follow-up

The Windows toolbar now has a Settings menu and a local security page. Registration defaults on; the dedicated local video processor defaults off and requires a current panel admin role. These switches were removed from panel configuration. The legacy upload-enable environment variable was removed; server-side active-session, account-binding, role, sync and storage checks remain.

Panel sessions previously used nonpersistent partitions, and every native open unconditionally issued a new sign-in challenge. Persistent account/panel partitions now retain cookies by default. The panel's session exchange can reuse a verified matching local account only after a new single-use directory grant is redeemed. Disabling retention uses temporary partitions; explicit logout or periodic reauthentication clears known sessions.

Local app lock adds a separate password, optional TOTP authenticator, a one-use recovery code, configurable startup/idle locking, Windows lock/suspend handling and main-process IPC enforcement. It does not change panel MFA. Local settings writes and encrypted directory session writes are serialized.

Validation added five session exchange cases, 14 native Node checks, and real Windows Electron runs using a disposable profile. The renderer completed password setup and authenticator confirmation; locked settings, panel visibility and directory IPC were denied. A separate process restored the encrypted lock settings and a persistent fixture session cookie. Settings were visually inspected at wide and narrow window sizes. Media Panel's production build and standalone TypeScript check passed; the focused panel suite totals 98 checks.

Browser checks against the local production build used 1,300 fixture media items. At 320, 390, 768 and 1440px, the title and avatar did not overlap. Repeated profile-menu toggles retained the border; pointer focus and small scroll reversals did not reveal the hidden header. The OTP separator had 12px on both sides at 320, 390 and 1440px. Selecting email and SMS generated exactly one action request each, with no extra Send code button. Real deliveries were disabled in this fixture.

New desktop directory grants now expire after 30 days instead of eight hours. The app can require an earlier 1- or 7-day sign-in, and every operation still checks directory account/session revocation. Existing eight-hour grants retain their original expiry; the next completed central sign-in issues the longer session. Integration tests assert the new token lifetime.
