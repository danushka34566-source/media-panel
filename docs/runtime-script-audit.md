# Runtime script audit

The Media Panel audit covered both executable inline scripts in the first-party
React tree, the two formatted-HTML render sites, and the configured page scripts.

The root shuffle reload bootstrap and the grid continuation preload used raw
script elements. Those execute when the browser parses server HTML, but React
does not execute them when inserting components during client navigation or
refresh. React also reports that mismatch in development.

Both now use `InlineDocumentScript`, following the installed Next.js guide for
preventing flashes before hydration. It preserves executable JavaScript in the
server document at the same position. Client rendering receives inert text data,
with hydration suppression limited to the intentional script-type difference.
The application does not suppress console errors or use `eval` or `new Function`
in client code.

The grid continuation also uses a client effect and React's preload API. It waits
while a reload is pending, checks the committed shuffle seed, and avoids existing
preload hints. A waiting observer is released on completion or unmount. This
also restores continuation preloading on client navigation, where the former raw
script did not execute.

The formatted album description and sidebar content pass through the existing
HTML sanitizer. Its tag allowlist excludes scripts; a regression check covers
script elements, handler attributes, and JavaScript links. Configured external
page scripts already use `next/script`.

Checks passed for document HTML and client script rendering, duplicate preload
prevention, stale cursor rejection, observer cleanup, reload and Back recovery,
grid streaming, shuffle actions, and formatted HTML. Browser checks verified the
early executable bootstrap and no script or hydration errors after client
navigation, router refresh, and an availability Server Action. The Finish Setup
home header uses the Nileframe mark and the same heading font as sign-in, checked
at 320, 390, and 1440 pixels.

All 40 focused regression checks passed. The production build completed with exit
code 0, including TypeScript and page generation. The seven changed source files
were hash-verified against the separate local build checkout.
