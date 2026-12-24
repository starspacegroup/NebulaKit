# Offline support

Off by default. Set `offline: true` in `src/lib/site.config.ts` to turn it on.

With it on, `src/routes/+layout.svelte` registers `src/service-worker.ts` (SvelteKit's own
auto-registration is switched off in `svelte.config.js`, so a site that leaves the flag off never
runs a worker). The worker:

- precaches the build and `static/` (under their `?v=` addresses) on install, including `/offline.html`, and serves those files
  cache-first;
- serves page navigations network-first, keeps good public responses, and answers a failed
  network from the kept copy, then from `/offline.html`;
- names its cache `<slug>-<build version>` and deletes older builds' caches when it activates.

It never touches `/admin`, `/api`, `/auth`, `/setup`, `/cart`, `/account`, `__data.json`, requests
with an `Authorization` header, non-GET requests, or other origins. A response is stored only when
it is OK, same-origin, sets no cookie, and is not `private`, `no-store` or `no-cache`.

Turning the flag off again unregisters the worker and deletes this site's caches on the next visit.

`static/site.webmanifest` carries `id` and `scope` of `/`, so an installed app and the worker
cover the same pages. The decisions live in `src/lib/utils/offline.ts` and are unit tested.
Change the wording of `static/offline.html` for your site.
