# Client helpers

Small, tested helpers for browser-side state. Each is opt-in: nothing here changes an existing
page until the page calls it.

## Persisted store (`src/lib/utils/persisted.ts`)

`createPersisted({ key, version, defaults, validators, migrations, debounceMs })` gives a
`load()`, a debounced `save(value)`, `flush()`, `clear()` and `dispose()`.

- The stored value is `{ v, data }`. A version newer than the code, a missing migration, or text
  that is not JSON gives the defaults. Loading never throws.
- Each field is checked by its own validator. A bad field takes its default; good fields stay.
- `migrations[n]` turns version `n` data into version `n + 1`.
- A pending save is written on `pagehide` and when the tab becomes hidden.
- Blocked or full storage is ignored; the app runs without saving.

The cart (`src/lib/shop/cart.ts`) and the chat history keep their own stored formats and were
not moved onto it, so existing browsers keep their data.

## Undo/redo history (`src/lib/utils/history.ts`)

`createHistory<T>({ limit })` keeps snapshots. Call `checkpoint(current)` before a change,
`undo(current)` / `redo(current)` to step (they return the snapshot to apply, or `null`), and
`batch(fn)` to make several changes one undo step. The oldest step is dropped past `limit`.

No admin delete action shows a toast today (they confirm first, and the delete is final on the
server), so no Undo button is wired. A page that soft-deletes can pass
`toast.success('Deleted', { action: { label: 'Undo', onClick } })`.

## Image prep (`src/lib/utils/image-prep.ts`)

`stripMetadata(file)` re-draws a JPEG, PNG or WebP on a canvas and re-encodes it in the same type,
which drops GPS position and camera details (the browser applies the EXIF rotation first). GIF,
SVG and anything over 40 MB come back untouched, and so does the original if encoding fails.
`makeThumbnail(file)` makes a 320 px JPEG. `inlineKind(mime)` is the allowlist of types shown
inside the app (png, jpeg, gif, webp, avif, mp4/webm/quicktime, common audio); SVG, HTML and PDF
download instead. `safeDownloadName(name)` cleans a name for a download link.

`ImageField` (the CMS image upload) has a "Strip location data from photos" checkbox, on by
default, that runs `stripMetadata` before the upload. The server still sniffs the bytes.

## Form guards and drafts (`src/lib/utils/form-guard.ts`, `form-draft.ts`)

`use:enhance={guardedEnhance(options)}` makes an admin form safe to press:

- one submit at a time; submit buttons are disabled while it runs and come back after;
- a failed request (a dropped connection or a crash) shows a plain notice at the top of the form
  and leaves what was typed in place;
- `confirm` asks first, with `confirmDialog` (never `window.confirm`). It is a string, a
  `ConfirmOptions` object, or a function of `{ submitter }` that returns either (or nothing) so
  one form can ask only for its Delete button;
- on success it fires a `form:saved` event on the form.

`use:guardNative` does the same for a form that posts with a full page load.

`use:draft={{ key }}` saves what is typed into the persisted store and puts it back after a
reload or crash, with a short notice. Passwords, files, hidden fields, checkboxes and any field
named like a secret are never kept; `data-no-draft` opts a field out. The draft is dropped on
`form:saved` or `reset`, and after 7 days. Use a key that is unique per form.

Examples: `/admin/redirects` (guard, draft, and a confirm on Delete) and
`/admin/settings/pricing` (guard).

## URL as view state (`src/lib/utils/url-state.ts`)

Keep filters, page, selection and the open item in the address, not in component state, so Back,
Forward, reload and a pasted link all show the same view.

`defineUrlState({ q: { type: 'string' }, status: { type: 'enum', values }, page: { type: 'int',
default: 1, min: 1 }, all: { type: 'bool' } })` names the fields. `useUrlState(schema, { getUrl,
goto })` gives `get()` (typed, always valid: a bad value reads as its default), `set(patch)` and
`href(patch)`. Defaults are left out of the URL and parameters the schema does not own are kept.
Typing in a `string` field replaces the history entry; any other change pushes one (override with
`history: 'push' | 'replace'` on a field).

Example: `/admin/orders`. The status links are `view.href(...)` and the search box writes `q`.

## Polling (`src/lib/utils/polling.ts`)

`usePolling(fetcher, { intervalMs, onChange })` returns `start()`, `stop()`, `refresh()` and
`state()`. It pauses while the tab is hidden, fetches at once when the tab comes back and the data
is older than one interval, doubles the wait after each failure (up to `maxIntervalMs`, default
8 x the interval), keeps the last good data flagged `stale` while it is failing, runs one request
at a time, and aborts the request in flight on `stop()`. Call `stop()` when the component goes
away.

Nothing in the template polls forever today. The cart's wait for a paid order
(`src/lib/shop/order-status.ts`) is a bounded wait of 20 seconds and keeps its own loop.
