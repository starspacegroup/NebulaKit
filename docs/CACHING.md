# Caching

No visitor sees an old file after a deploy or a content change, and a file that did not change
stays cached.

| What                            | Address                        | Cache                                       |
| ------------------------------- | ------------------------------ | ------------------------------------------- |
| Built JS, CSS, imported assets  | hashed name (`_app/immutable`) | one year, `immutable` (set by the adapter)  |
| Files in `static/`              | `?v=<content hash>`            | the host's default, or a week in `_headers` |
| Uploads (`/media/<uuid>.<ext>`) | a new key for each upload      | one year, `immutable`                       |
| HTML                            | the page address               | revalidated on each use                     |

## Rules

1. Name a `static/` file with `asset('/file.png')` from `$lib/asset`, everywhere: markup, meta
   tags, JSON-LD, server routes. For an address that comes from data, use `assetIfStatic(url)`.
2. Better still, import the file (`import logo from '$lib/assets/logo.png'`) or use it in CSS by a
   relative `url()`. Vite hashes it and no helper is needed.
3. Never write a new file over an old upload key. A replaced file gets a new key.
4. HTML without its own `Cache-Control` gets `max-age=0, must-revalidate` (`private, no-cache` when
   signed in). Do not give HTML a browser `max-age`. `s-maxage` is for the edge only.
5. Do not mark a `static/` file `immutable`: people can ask for it without `?v=`.

## Add a static file

Put it in `static/`, then name it with `asset()`. That is all: the hash is made at build time
(restart is not needed in `vite dev`).

- `app.html` keeps plain `%sveltekit.assets%/file`; the build adds `?v=` to each.
- The icons listed in `static/site.webmanifest` get `?v=` in the built file.
- A file that must keep a bare address (robots, well-known files) needs an entry with a reason in
  `ALLOW` in `tests/unit/asset-versions.test.ts`. That test fails on every other bare address. A
  path that does not exist fails the build.

Open tabs are covered in [UPDATES.md](UPDATES.md), the service worker in [OFFLINE.md](OFFLINE.md).
