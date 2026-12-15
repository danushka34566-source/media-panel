# Profile, search and refresh behavior

The profile's Account, Security, Connections and Preferences controls switch a single visible tab panel. The native Base UI indicator animates its position and size; reduced-motion preferences disable that animation. Inactive panels become hidden immediately. Profile verification uses the same branded entry layout, method picker and code controls as sign-in verification. The two-factor control uses only its accessible switch.

The search field was compared with `e736c15d` (August 31, 2026). Its existing simple row layout is retained, with an explicit compact height and no field border or shadow. The apparent inner layer came from the global keyboard-focus background gradient, even though the input's background color was transparent. That gradient now excludes the command input. Quick Access uses the same item padding and label alignment as the other navigation groups. Recents remains conditional on a positive available count; regression tests cover both availability states and its destination.

Refresh reshuffling is restricted to the home gallery and Grid/Full route families. Both the server reload-ticket handler and client recovery decision enforce the route scope. Search, media detail, authentication, profile, panel selection and admin refreshes preserve the existing seed, including when a matching reload ticket is present. Automatic recovery and Back/Forward traversal continue to preserve the order.

The change does not replace browser history entries or reset its stack. Production Chromium fixtures use both the native Navigation API and a fallback mode without it to check gallery-to-profile navigation, refresh, Back, Forward and a second refresh. Tests use disposable databases and virtual authenticators. Physical mobile browsers and deployed provider configuration are separate from these local checks.

Related authentication, profile, Google-linking, command-menu, shuffle and history regression coverage passes: 181 tests in eleven suites. The production build and scoped lint also pass. See [profile security](profile-security.md) for the Google email-change and deferred Google-link verification flows.
