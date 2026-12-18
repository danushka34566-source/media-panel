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

Safari can also restore the current tab while losing the state attached to
older history entries. The installed App Router ignores a null `popstate`
state, leaving the last media rendered at the older entry's URL. The startup
guard now covers this case after hydration too: an entry without a usable
router tree reloads the selected URL before stale router handlers can run.
Hash-only movement on the same route keeps its normal behavior.

A tab-local, bounded checkpoint retains the identity, URL and predecessor
fields of up to 256 actual entries. It contains no router trees, account data
or media payloads. When Safari drops an entry's state, only a uniquely matching
recorded adjacent entry can restore those small fields. A reload can restore
the current checkpoint when its URL, history length and navigation context
match. Existing native entry metadata remains authoritative; new tabs,
external entries, redirects and pruned forward branches do not inherit an
unrelated entry. The checkpoint adds no browser entries and cannot recreate
a browser history stack that the browser itself has destroyed.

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
Also simulate state loss on an older entry and traverse to it after many
media visits. Assert the selected media renders, Back remains available after
the corrective and explicit reloads, and browser Back/Forward still traverse
the existing stack with the same shuffle seed.
