# Lighthouse monitoring

Scores for this app's own public pages, refreshed on a schedule and shown at
`/admin/lighthouse` with the specific audits that failed.

## Why PageSpeed Insights, not Lighthouse

Lighthouse drives a real Chrome. A Cloudflare Worker has no browser and could
not afford the CPU if it did — and this project deploys to Cloudflare **Pages**,
which, unlike Workers, has **no Cron Triggers** to run one on.

Google's PageSpeed Insights API runs Lighthouse on Google's infrastructure and
returns the whole report over plain HTTP, so the audit becomes a `fetch`. No
browser, no CI, no build step, and it works for an app generated from this
template on the day it is first deployed.

**The cost, stated plainly:** PSI can only reach a public URL. It cannot audit
`localhost`, a preview behind Cloudflare Access, or anything before the first
deploy. `site.url` has to be real. Until it is, `/admin/lighthouse` says so
rather than showing an empty table.

## Scheduling

There is no cron in a Pages deployment, so the template ships a small Worker
that provides one: `cron-worker/` fires `/api/cron/lighthouse` daily (04:43 UTC)
with the shared `CRON_SECRET`. Deploy it as described in
[SCHEDULED_JOBS.md](./SCHEDULED_JOBS.md): `wrangler deploy` in `cron-worker/`,
and set `CRON_SECRET` on both the Worker and the Pages project.

The endpoint is still a plain authenticated POST, so a GitHub Actions
`schedule:` or any other host works if you prefer it:

```bash
curl -X POST https://your-app.example/api/cron/lighthouse \
  -H "Authorization: Bearer $CRON_SECRET"
```

Runs are claimed once per scheduled minute, recorded, and listed at
`/admin/scheduled-jobs`.

**Daily is plenty.** PSI's keyless rate limit will not tolerate much more, and
these scores do not move hourly. `?strategy=desktop` audits the desktop form
factor; the default is mobile, which is what Google ranks on. The two are
stored separately because PSI scores them very differently.

`PAGESPEED_API_KEY` is optional and only raises the rate limit.

## Without Google: the GitHub Action

PSI's keyless quota is shared by the whole internet and is often used up (HTTP 429). The other way in
is to run Lighthouse yourself and send the result to the site:

- `.github/workflows/lighthouse.yml` runs daily (04:43 UTC) and on demand. It is **opt-in**: it does
  nothing until the repository has the variable `SITE_URL` (the live origin) and the secret
  `CRON_SECRET` (the same value as the site's `CRON_SECRET`).
- `scripts/lighthouse-report.mjs` (`bun run lighthouse:report https://your.site [mobile|desktop]`)
  asks the site for its page list (`GET /api/lighthouse/report`, the same derived list as the sweep),
  runs `lighthouse@12` on each page, reduces the report to what the admin page shows, and posts it
  (`POST /api/lighthouse/report`). The bearer is `CRON_SECRET`; an unset secret is a 503, never an
  open endpoint. The route is not under `/api/cron` because it is not a scheduled job of the app.
- The posted report is checked (known path, known strategy, real Lighthouse categories) and stored
  like a PSI result. A failed PSI sweep never overwrites a page's last good scores.

## What is stored

Two tables (`migrations/0015_lighthouse_audits.sql`):

- `lighthouse_audits` — one row per `(path, strategy)`: the four category
  scores, when it ran, and an `error` when the run failed.
- `lighthouse_findings` — the audits that scored below Lighthouse's own 0.9
  "good" boundary, with the title, description and display value.

**Latest only, not history.** Both tables are keyed on `(path, strategy)` and
each run replaces its own rows, so the table size is bounded by the number of
public pages forever. The trade is deliberate: no trend chart, and in exchange
no retention cron to forget and no table that grows with time. Add history by
dropping the unique constraint and stamping a run id.

A failed run stores `NULL` scores and a reason, never zeros — a zero is a real
score and would read as a catastrophic page.

## What is audited

`auditablePaths()` returns whatever `SITEMAP_ROUTES` in
`src/lib/agent-discovery.ts` already calls public. Derived rather than listed,
so a new public page is audited without anyone remembering — and a page
deliberately kept out of the sitemap is not quietly sent to Google either.

## Two doors, on purpose

| Route                        | Authenticates               | Caller                      |
| ---------------------------- | --------------------------- | --------------------------- |
| `POST /api/cron/lighthouse`  | `CRON_SECRET` bearer        | a scheduler                 |
| `POST /api/admin/lighthouse` | the session, `requireAdmin` | a person pressing "Run now" |

They do not accept each other's credential, and a test pins that. A bearer
secret that works from a browser is a secret in a browser.

## Gotchas

- The sweep is **sequential**. PSI rate limits hard without a key, and a burst
  of parallel requests is the reliable way to get 429s on all of them. On a
  schedule, finishing slowly beats failing quickly.
- `auditPath` **never throws**. One unreachable page must not abandon the rest
  of the sweep, and "PSI could not reach /contact" is something the admin page
  has to be able to show.
- An audit scored `null` is Lighthouse's marker for informative, manual and
  not-applicable checks. It is neither a pass nor a failure, and listing them
  would bury the real findings.
