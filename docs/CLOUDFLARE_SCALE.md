# Cloudflare scale patterns

What goes wrong on D1, KV and Workers once a site has real traffic, and what the template does about
it. These come from an audit of the apps made from this template (2026-11-05). Check each item before
you add a feature that touches the same resource.

## Prune what you write

Every table that grows with traffic needs a delete that something calls. A prune function nobody
calls is the most common fault in the audit: `cleanupExpiredSessions` existed and only its test
called it.

- Add a job to `src/lib/server/scheduler/registry.ts` (or extend an existing retention job when the
  cron slots are used up: a Worker has a small cap on cron triggers). See `docs/SCHEDULED_JOBS.md`.
- Delete in bounded batches with `deleteInBatches` (`src/lib/server/bounded-delete.ts`), never one
  unbounded `DELETE`. A backlog drains over several runs.
- Today the template prunes `page_view_daily` (400 days), audit rows (365), sign-in events (90),
  expired sessions (daily, in `prune-audit`) and scheduler run history. `email_log` and
  `api_key_calls` have no retention yet; add one before either grows large.
- Compare an expiry with the stored format. Sessions keep `expires_at` as text, and
  `datetime(expires_at)` wraps the column, so an index on it cannot be used; test with a row on each
  side of the cutoff.

## Counters in KV are not atomic

KV is eventually consistent and allows about one write per second to a key. A read-modify-write on a
KV counter loses increments when requests run in parallel, so a limit built on it can be passed.

- The login throttle (`src/lib/server/login-throttle.ts`) is read-modify-write on KV. It is a
  best-effort brake with a proved decision rule, not a hard guarantee; a Durable Object counter is
  the way to make it exact.
- For a limit that must hold (money, a daily spend cap, a quota), use a D1 upsert
  (`INSERT ... ON CONFLICT DO UPDATE SET n = n + 1 RETURNING n`), which is atomic, or a Durable
  Object. See `src/lib/server/request-limit.ts`.
- Do not use KV `list()` on a request path: the free plan allows 1,000 lists a day.

## Stream bodies, do not buffer them

`await request.arrayBuffer()` or `await object.arrayBuffer()` holds the whole file in the 128 MB
Worker. Pass `request.body` straight to `BUCKET.put(key, request.body, ...)` after checking
`Content-Length` against a cap, and return `object.body` for a download. A declared length is not
proof, so also count the bytes as they stream and abort past the cap. Give each upload a unique key so
two files with one name cannot overwrite each other.

## Fewer round trips

- Writes that must succeed together go in one `db.batch([...])`, not separate awaits.
- Do not run a query per row in a loop (an N+1). Use one `IN (...)` or `GROUP BY` query.
- Name columns instead of `SELECT *`, and give every list a `LIMIT`.
- Add an index for each `WHERE`/`ORDER BY` a hot page uses, and run `bun run check:queries`.
- Page views are written on the request path; keep new per-request writes out of the hot path or
  send them through `waitUntil`.
- A public write endpoint (sign-up, contact, a form that calls a paid API) needs Turnstile and a
  rate limit. See `docs/FREE_TIER_GUARD_RAILS.md`.
