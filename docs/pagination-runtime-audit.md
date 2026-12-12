# Full and Grid pagination runtime audit

The failure was reproduced with a production Next.js server, a disposable
PostgreSQL database containing 1,300 photos, and a private panel session.
Large `/api/media/grid-page` responses returned HTTP 200 and `Content-Encoding:
gzip`, but browser decoding still left gzip bytes instead of JSON. The route
compressed its payload before Next.js applied transport compression. Retrying
sent the same request and reproduced the same JSON parsing failure.

The route now returns JSON and lets Next.js perform HTTP compression. Pagination
limits, private response caching, visibility filters, and authorization remain
in place. The regression check verifies that large route responses are JSON
before the framework applies transport encoding.

The rebuilt production server passed real HTTP checks for ordered and shuffled
Full and Grid pages. Gzip responses decoded as JSON with 24 Full photos and 288
Grid photos per tested initial continuation.

Chromium loaded the Grid's first 96 photos, followed by continuations of 288,
864, and 52 photos, reaching all 1,300 records. Full successfully fetched
24-photo batches at offsets 24, 48, and 72. Neither view showed a retry error.
Images were fulfilled with a local fixture so the checks exercised real panel
pagination without accessing production storage.

Already authenticated, fully verified users now leave `/sign-in` for `/`,
regardless of role. Sessions that still require MFA retain their verification
redirect. Browser checks covered a signed-in visit to `/sign-in`, a fresh
password sign-in, and returning with Back after signing in. All reached home.
The panel sign-in screen no longer offers Continue with Nileframe.

Focused regression checks cover route validation and encoding, scroll loading
and recovery, auth redirects, pending verification, and route retry behavior.
