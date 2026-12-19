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
recorded adjacent entry can restore those small fields. When the browser loads
an older entry into a fresh document and the old document missed the traversal,
`back_forward` timing also permits a uniquely matching recorded URL. Ambiguous
repeated URLs are not assigned an inferred identity. A reload can restore
the current checkpoint when its URL, history length and navigation context
match. Existing native entry metadata remains authoritative; new tabs,
external entries, redirects and pruned forward branches do not inherit an
unrelated entry. The checkpoint adds no browser entries and cannot recreate
a browser history stack that the browser itself has destroyed.

Header availability is independent of whether a destination URL is exposed.
The Navigation API sees only a contiguous same-origin subset of the browser
history. A negative `canGoBack` flag must not hide a recorded real predecessor
that ordinary browser Back can still reach. Entries are resolved by stable key, rather than assuming
the current index and returned list are aligned. A working native Back action
with no readable URL uses the same arrow as a button; it never substitutes a
Grid URL or writes a synthetic entry. Without a native or recorded predecessor,
the control stays hidden; `history.length` alone never proves that Back exists,
since it also counts forward entries. Normal Back/Forward stays
with the browser. Source metadata is retained on all browsers, and the header
resyncs on traversal, pageshow, focus and visibility recovery, with bounded
post-resume checks instead of continuous polling.
Distinct entries at the same URL and native hash entries also remain usable;
a different destination URL is not required for a real Back traversal.
For a fresh browser traversal with repeated recorded URLs, the header can
retain a boolean Back capability when every matching record has a predecessor.
It assigns no old identity or destination in that case. The capability stays
on the selected native entry through framework replacements and reloads, and
does not carry to newly pushed entries. A possible first-entry match prevents
this fallback, and an exposed complete native list still decides its boundary.
If a restored entry retains its identity but loses its predecessor fields,
the matching checkpoint repairs those fields before hydration. A pagehide
checkpoint must also preserve the recorded predecessor rather than overwrite
it with the partially lost state. Surviving conflicting native fields win.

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

Mobile and low-memory preview playback also has a steady decoder limit of
three, including warm previews, with at most two starting at once. Prepared
previews no longer bypass the limit. Selected cards get priority and every
card keeps its poster. A preview detached by a cached/hidden route releases
its source even while its DOM is connected, and restores the source when
reattached. Strict Mode effect replay must retain a still-active source.
