# Cross-site write guard

From the SpaceBot security review (2026-10-20): every route that mutates data and authenticates by
cookie must check the `Origin` header, ideally in one hook rather than route by route.

`originGuardHandler` (`src/hooks.server.ts`, logic in `src/lib/server/origin-guard.ts`) runs before
`authHandler` for every request:

| Request                                                                        | Verdict         |
| ------------------------------------------------------------------------------ | --------------- |
| `GET`, `HEAD`, `OPTIONS`                                                       | exempt          |
| path under `/api/v1/webhooks` or `/api/cron` (whole segments)                  | exempt          |
| carries an `Authorization` header (site API key, bearer secret)                | exempt          |
| carries no `session` cookie (public forms: contact, subscribe)                 | exempt          |
| `Origin` matches the site (request origin or the https-upgraded public origin) | allow           |
| `Origin` present and different, or `null`, or unparseable                      | **403**         |
| no `Origin`: `Referer` same-origin / different                                 | allow / **403** |
| neither: `Sec-Fetch-Site` `same-origin` or `none` / anything else              | allow / **403** |
| none of the three headers (not a browser)                                      | allow           |

Why those exemptions are safe: a webhook or cron call authenticates with its own secret and reads no
session (a test fails if an exempt route reads `locals.user`); a bearer header is not ambient, so a
forged cross-site form cannot attach it; with no session cookie there is nothing to ride.

Rules for new code: do not add a per-route opt-out; a new machine caller goes in
`ORIGIN_EXEMPT_PREFIXES` and authenticates with its own secret. SvelteKit's `csrf.checkOrigin` stays
on (it covers form posts); this guard is the JSON side.

Property and hook tests: `tests/unit/origin-guard.test.ts`.
Known gap: a browser that sends no `Origin`, `Referer` or `Sec-Fetch-Site` on a cross-site write would
pass; no current browser does.
