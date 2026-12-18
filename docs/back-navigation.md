The reproduced WebKit failure needs a traversal during document startup: visit
many media details, go Back through the trail, reload, and press Back while the
client bundles are still loading. The address bar moves to the older entry but
the new document can retain the reloaded media's HTML with an inert Back link.
Ordinary sequential Back/Forward and a completed reload do not reproduce it.

The history startup script runs in the document head, before hydration. A
different-route traversal before the router is ready reloads the entry the
browser actually selected. Stale startup push/replace calls cannot overwrite
that target while it is loading. This adds no entries, clears no history, and
does not reconstruct a parallel navigation trail.

Navigation timing also detects a traversal that happened before the inline
script was parsed. This check excludes HTTP redirects and hash-only changes.
Once the root client mounts, normal navigation stays with the router. An
unhydrated document restored from BFCache gets the same startup recovery.

Expired-document recovery also reloads the browser's currently selected entry,
including hash URLs. A cached document must not redirect a later Back traversal
to the URL captured when that document originally expired.

Relevant regression suites are `history-startup`, `back-navigation`,
`page-resume-recovery`, and `public-view-switcher`. Browser verification must
check both the current URL and the visible main media, including a delayed
startup/reload. Checking only that the URL changes misses this failure.
