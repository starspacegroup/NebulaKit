# Public page edge cache

Anonymous visitors to public pages can be served from Cloudflare's edge, so a viral spike does not spend the free-tier Function budget (100,000 requests a day). It is **off by default**. Otherwise a page is revalidated on each use ([CACHING.md](CACHING.md)).

## Switch it on

Set the `PUBLIC_PAGE_CACHE` variable (Pages settings or `[vars]`) to the route classes you want, as `class:sMaxAge[:swr]`:

```
PUBLIC_PAGE_CACHE="home:60,content:120:600,shop:60"
```

| class     | routes                                       |
| --------- | -------------------------------------------- |
| `home`    | `/`                                          |
| `content` | `/[contentType]` and `/[contentType]/[slug]` |
| `shop`    | `/shop` and `/shop/[slug]`                   |
| `pages`   | `/p/[slug]`                                  |

`sMaxAge` is the fresh window at the edge in seconds (1 to 86,400). `swr` is how long the edge may serve a stale copy while it refreshes (default five times `sMaxAge`). `swr` goes in `CDN-Cache-Control`, so only the edge serves stale; a browser always asks again. A typo means that class stays off. Everything else (admin, API, auth, cart, profile, shared wishlists) is never touched.

## What is never cached

`publicCacheHandler` (`src/hooks.server.ts`, rules in `src/lib/server/public-cache.ts`) leaves a response alone when it:

- sets a cookie,
- is not a 200 HTML page (errors and redirects are never cached),
- answers anything but GET or HEAD,
- already has a `Cache-Control` of its own (a route that chose one, or the markdown variant that agents get, which is `no-store`).

A request from a signed-in user, or one that carries an `Authorization` header, gets `private, no-store` on an enabled class, so a per-user render is never shared.

## Trade-offs

- A cache hit never reaches the Worker, so the page-view counter does not see it. Turn this on when traffic matters more than exact view counts.
- A published edit shows after the fresh window ends. Keep `sMaxAge` short (60 to 300 seconds) unless the content rarely changes.
- Cloudflare ignores `Vary` for cache keys except `Accept-Encoding`. Markdown for agents is `no-store`, so it never enters the shared cache.

Tests: `tests/unit/public-cache.test.ts` (including a property test that no shared-cache header is ever produced for a signed-in, credentialed or cookie-setting response).
