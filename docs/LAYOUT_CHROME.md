# Root layout cache

`src/lib/server/layout-chrome.ts` gives every page the AI flag, the CMS command-palette items and the Google Analytics id. They are the same for every visitor and change only when an admin edits something, so the layout no longer pays for them on every view.

- AI flag: read straight from KV (`ai-provider-status.ts`), no self-request through the hook chain.
- `syncContentTypes` runs once per isolate (the registry is code; a deploy starts new isolates), retried if it fails.
- Visitors share one copy for `LAYOUT_CHROME_SECONDS` (300) through `read-cache.ts` (memory plus the Cache API, stale on failure).
- An admin always reads fresh, and that copy replaces the shared one (`primeReadCache`).
- Admin writes the chrome shows call `invalidateLayoutChrome()`: CMS item and type writes, the AI provider keys, the analytics connection. The writer's own isolate and edge serve the edit at once; other isolates converge within the TTL.
- The cache key carries a version (`layout:chrome:v1`). Bump it when the shape changes.
- Outside Workers (tests, plain dev) there is no Cache API and everything reads live.

Tests: `tests/unit/layout-server.test.ts`, `tests/unit/read-cache.test.ts`, `tests/unit/layout-chrome-invalidate.test.ts`, `tests/unit/ai-provider-status.test.ts`.
