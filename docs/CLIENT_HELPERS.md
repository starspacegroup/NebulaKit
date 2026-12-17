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
