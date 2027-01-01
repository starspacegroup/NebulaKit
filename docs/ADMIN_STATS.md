# Admin Stats — first-party, cookie-free analytics

NebulaKit ships its own analytics rather than a third-party tag. Everything is a
**daily aggregate counter in D1**: no raw request rows, no cookies, no
identifiers, no IP addresses, and therefore nothing to put a consent banner in
front of.

Live on the admin dashboard, **`/admin`**, gated on the per-admin `can_view_stats` grant. Admins without the grant still land on `/admin`, but see no stats. The old `/admin/stats` URL redirects there.

An optional Google Analytics tag can be connected alongside it at
**`/admin/analytics`** — off unless an owner turns it on. See
[Google Analytics (optional)](#google-analytics-optional).

| Panel                 | Answers                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| **Overview**          | Users, admins, content items, contact forms, chat messages                                        |
| **Growth over time**  | New users and new content per month, gap-filled, with cumulative totals                           |
| **Platform usage**    | How close you are to Cloudflare's plan limits, and whether today is on track to blow through them |
| **Traffic**           | Views over time, by route, by referrer, by country                                                |
| **Audience**          | OS, browser, device, language, viewport — coarse buckets only                                     |
| **Content by status** | Published / draft / archived                                                                      |

---

## Setup

1. **Apply the migrations** (`0007`–`0009`, and `0030` for the bot split):

   ```bash
   bun run db:migrate:local     # or db:migrate for remote
   ```

2. **Grant yourself access.** The owner sees the dashboard stats automatically. Any other admin
   needs `can_view_stats`:

   ```sql
   UPDATE users SET can_view_stats = 1 WHERE email = 'someone@example.com';
   ```

3. **Schedule the retention prune** (optional but recommended — without it the
   counter tables grow one row per day forever). The template ships the
   scheduler: deploy `cron-worker/` and set `CRON_SECRET` on it and on the Pages
   project (see [SCHEDULED_JOBS.md](./SCHEDULED_JOBS.md)), and it calls
   `/api/cron/prune-view-stats` daily at 03:17 UTC. Any other scheduler can POST
   to the endpoint too:

   ```bash
   curl -X POST https://your-app.example.com/api/cron/prune-view-stats \
        -H "Authorization: Bearer $CRON_SECRET"
   ```

   Each run deletes at most 5000 rows, so a long-neglected site drains its
   backlog over several nights rather than in one statement.

   Retention is 400 days — roughly 13 months, so year-over-year comparisons still
   have last year to compare against. The prune covers all six counter tables,
   including `platform_usage_daily`; nothing else deletes from any of them.

That's it. Collection starts on the next request; no client-side script, no
account, no API key.

---

## What gets collected, and what doesn't

Two server hooks in `src/hooks.server.ts` do all the writing, both **after**
`resolve()` and both fire-and-forget via `waitUntil` — no visitor ever waits on a
counter, and a stats failure never breaks a page.

**`pageViewsHandler`** records a _page view_. It is deliberately narrow: a
matched route id, `GET`, status 200, `text/html`, and not an `/admin`, `/api` or
`/setup` route. It runs last in the sequence so `locals.user` is populated and
the signed-in count is accurate. Each view is also classed as probably real, a
likely bot or a known bot (see "Real visitors and bots" below); only the probably-real
ones reach the detailed counters.

When the request was for a CMS item, the content route has already put that
item's id in `locals.viewedContentId`, and the hook reads it back — so
attributing a view to a post costs no extra query. Any route can opt in the same
way; nothing else in the pipeline changes.

**`usageHandler`** records a _billable Function invocation_ — a strictly larger
set including bots, `/api/*`, redirects, 404s and non-GET. It runs first so
nothing that returns early goes uncounted.

The two numbers are _supposed_ to disagree. The gap between them is diagnostic,
and it is usually bot traffic.

### Privacy specifics

- **The raw User-Agent is never stored.** It is read in the hook, mapped to a
  small closed vocabulary (`'Windows'`, `'Chrome'`, `'mobile'`, …), and dropped. A
  full UA string is quasi-identifying; a value from a fixed list is not.
- **Country comes from the Cloudflare edge** (`platform.cf.country`). No IP is
  read or stored. It stays `(unknown)` in local dev.
- **`path_key` is the SvelteKit route id** (`/blog/[slug]`), never the resolved
  URL — so a million posts are one row, and slugs and query strings cannot leak
  into the analytics table.
- **Referrers are stored host-only**, bucketed to `(direct)` when absent or
  same-site.
- **Viewport** is the one dimension headers cannot supply, so the root layout
  beacons the bucketed `innerWidth` once per session to `/api/stats/viewport`.
  Only the breakpoint bucket is stored; the raw width is validated and discarded.
- **Page-view stats are the whole story for visitors.** The one place the site can store an
  IP address is the owner's opt-in sign-in tracking
  ([SIGN_IN_TRACKING.md](SIGN_IN_TRACKING.md)): off by default, people who are signing in only,
  never page views.

---

## Real visitors and bots

Every page view is classed from its request headers (`src/lib/utils/traffic-class.ts`). The
headers are read once and never stored; only the class is counted.

| Class        | Dashboard label | Meaning                                                                                                                                                                                 |
| ------------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `human`      | Probably real   | Behaves like a browser                                                                                                                                                                  |
| `likely-bot` | Likely bots     | Does not say it is a bot, but is automation, a script, has no User-Agent, or a "browser" missing headers every real browser sends (`Accept-Language`, and `Sec-Fetch-*` from Chrome 80) |
| `bot`        | Known bots      | Names itself (search engines, link previews, monitors, SEO tools), or Cloudflare has verified it                                                                                        |

If Cloudflare Bot Management is on the plan, a bot score under 30 also makes a view a likely
bot. Nothing else is needed from the plan: the rules work without it.

`traffic_class_daily` counts **every** view by class: at most three rows a day. The detailed
counters (pages, referrers, countries, audience, content, the charts) count **probably-real
views only**, so they describe visitors, not crawlers. The "Who is visiting" card on the
dashboard shows the split for the selected window. Bots used to be dropped before counting;
now they are counted by class and nothing else.

It is a guess, and says so. A scraper that copies a browser's headers looks real, and a
real visitor with a privacy tool that strips headers can look like a likely bot. The rules
lean toward "probably real" when unsure: hiding a visitor costs more than counting a bot.
To change what counts as a bot, edit `BOT_UA`, `AUTOMATION_UA` or `classifyTraffic()`; the
rules are pure and covered by `tests/unit/traffic-class.test.ts`. The numbers before
migration 0030 have no split.

---

## Schema

Seven page-view counter tables plus the usage meter, all upserted on
`PRIMARY KEY (day, …)`:

```yaml
page_view_daily: { day, path_key, views, signed_in } # route-level, the spine
page_view_hourly: { day, hour, views, signed_in } # totals only — 24 rows/day
referrer_daily: { day, referrer_host, views }
country_view_daily: { day, country, views }
view_dimension_daily: { day, dimension, value, views } # os|browser|device|language|viewport
content_view_daily: { day, content_id, views } # per CMS item — see the warning below
traffic_class_daily: { day, class, views } # human | likely-bot | bot — 3 rows/day
platform_usage_daily: { day, requests, not_found, bot, updated_at }
```

`view_dimension_daily` is one generic table for every low-cardinality dimension,
so adding a dimension is a new `dimension` value rather than a migration.

`page_view_hourly` carries no path/referrer/country breakdown on purpose — that
is what keeps it at 24 rows per day instead of 24× the daily table. It exists
because the 1-day traffic window would otherwise render as two fat bars
(yesterday and today-so-far).

**`content_view_daily` is the one table whose size is not bounded by
construction.** Every other counter here is keyed on a fixed route table or a
closed bucket vocabulary, so its row count has a ceiling you can name in
advance. This one grows with your catalogue — up to one row per published item
per day — because that is what "which posts do people actually read" costs. It
is pruned by the same retention cron as the rest, and on a site with no CMS
traffic it is never written to at all: only the content-item route sets an id.
If you run a large catalogue with a long retention window, this is the table to
watch.

---

## The platform-usage meter

Workers Free is **100,000 requests per UTC day, shared account-wide**, and the
site simply stops serving when it runs out. `projectUsage()` answers the only two
questions that matter: how much of today's allowance is gone, and — at the
current rate — do you run out before the UTC reset (`willExhaustToday`). Past the
paid plan's 10M included monthly requests it also estimates overage in USD.

### Why it's buffered

A D1 write per request would roughly double write volume and eat the free-tier
write allowance at exactly the traffic level where you can least afford it. Each
isolate counts in memory and flushes on a **rate limit, not a batch size**:

```
flush if:  pending >= 25              (hard cap)
        or lastFlush === null         (first request this isolate has seen)
        or now - lastFlush >= 1000ms
```

Batching by count alone breaks at _low_ traffic — the common case — because an
isolate holding 1–3 counts may never receive another request to trigger the
flush, and those counts die with it. Rate-limiting inverts that: a quiet site
writes on essentially every request (cheap, and accurate), a busy one is capped
at ~1 write/second/isolate. A day rollover flushes the old day's remainder under
the old key first, so counts never fold into the wrong day.

Counts can be lost when an isolate is evicted holding an unflushed remainder, so
this is a slight **under-count and a floor, not a billing-grade figure**.
Cloudflare's dashboard stays the source of truth; this exists for early warning.

---

## Access control

```
canViewStats             = isOwner || isSuperAdmin || can_view_stats grant
canManageStatsConnection = isOwner || isSuperAdmin
```

The `/admin` page load checks `canViewStats()` itself, as defence in depth — the
admin layout guard already blocks non-admins, so this only ever _narrows_.
`/admin` is every admin's landing page, so an admin without the grant gets the
page without stats data rather than a 403. The query never runs for them.

`can_view_stats` defaults to 0 so existing admins don't silently gain access on
upgrade. It is refreshed from the database on every request by the auth hook, so
revoking it takes effect without waiting for a re-login.

Since migration `0021_` the same grant is also the `stats` permission in the
per-area system (`src/lib/access/permissions.ts`). Migration 0021 mapped
`can_view_stats = 1` admins to a `stats` row, the hook treats either as the
grant, and the user admin API keeps the two in step when an owner or superadmin
edits an admin's areas. `canViewStats()` is unchanged.

---

## Google Analytics (optional)

Nothing third-party loads until an owner connects it. `/admin/analytics` takes
**either** a GA4 Measurement ID (`G-ABCD123456`) **or** the whole pasted
`gtag.js` snippet — Google hands people one form in some places and the other
elsewhere, and `parseMeasurementId()` reads the ID out of both. A GTM container
ID and a legacy `UA-` ID are each rejected with the specific reason, rather than
falling through to "invalid".

The connection is one KV key, `analytics_config`:

```yaml
provider: ga4
measurementId: G-ABCD123456
enabled: true
updatedAt: 2026-08-28T10:00:00.000Z
```

Four properties are load-bearing:

- **Owner-only, on every verb.** `canManageStatsConnection` — the same policy
  that already governed a connected analytics account. An admin holding
  `can_view_stats` reads the built-in numbers but does not get to point this
  site's visitors at a third party.
- **The stored ID is re-validated on read.** `readAnalyticsConfig` rejects
  anything failing `GA4_MEASUREMENT_ID` and resolves to "not connected". The
  write path is owner-only, but a value edited straight into KV must never reach
  a `<script src>`.
- **`enabled: false` stops the tag loading**, it does not merely hide it in the
  admin UI. `getActiveMeasurementId` returns `null`, so the root layout hands the
  client nothing.
- **Page views are sent by the app, not by gtag.** `installGtag` configures the
  tag with `send_page_view: false` and `GoogleAnalytics.svelte` sends a
  `page_view` per `$page` change. SvelteKit routes on the client, so gtag's own
  automatic tracking would count the first document of a visit and nothing after
  it.

`ANALYTICS_EXCLUDED_PREFIXES` (`/admin`, `/api`, `/setup`) mirrors the
`pageViewsHandler` exclusions, so the owner's own admin traffic skews neither set
of numbers. The exclusion is applied **client-side**: the root layout's server
load does not re-run on client-side navigation, so it returns the ID for every
path and the component decides per route.

This is additive and does not change the built-in stack's posture — but GA
itself sets cookies and collects per-visitor data, which is a different posture
from the counters above. Connecting it is the point at which a consent banner
may become your problem. Reports are read in Google's own console; the kit
renders no GA data.

---

## Reading the numbers from outside

An external dashboard — the StarSpace Dashboard's NebulaKit widget, or anything
else you trust — can read the admin dashboard's numbers as JSON:

```
GET /api/stats/summary?window=7&tz=America/Phoenix
Authorization: Bearer nks_…
```

The response is the object `/admin` renders (`stats`, `traffic` (including `classes`: views by who they probably came from), `usage`,
`trafficWindow`, `trafficNowHour`) plus `site: { name, url }` and
`generatedAt`. Both readers call `loadStatsSummary()` in
`src/lib/server/stats-summary.ts`, so they cannot disagree. `window` takes the
same 1 / 7 / 30 / 90 values as the page.

**The token** is issued by the owner on `/admin/analytics` ("Dashboard
access"). One per site, no scopes: the endpoint is read-only and aggregate-only,
so there is nothing to scope. Only its SHA-256 is kept, in the KV key
`stats_api_token`; the plaintext is shown exactly once, at issue. **Rotate**
issues a new one and invalidates the old; **Revoke** removes it and the next
read answers 401 with a message that says so. Issuing, rotating and revoking are
owner-only (`canManageStatsConnection`), the same policy as connecting Google
Analytics — an admin with `can_view_stats` reads the page but does not hand out
a standing credential for it.

**One-click connect.** Next to Issue/Rotate, the owner sees **Add to StarSpace
Dashboard**. It POSTs to the same owner-only route (`/api/admin/settings/stats-token`,
same CSRF and owner checks, same read-only token; there is no broader scope), then
sends this tab to

```
<DASHBOARD_URL>/connect/nebulakit#site=<origin>&token=<token>&name=<site name>
```

`DASHBOARD_URL` is a constant in `src/lib/site.config.ts`
(`https://dashboard.starspace.group`); the link is built by
`src/lib/utils/dashboard-connect.ts`, which refuses anything but an https origin and
drops any path or query of its own. All three values are `encodeURIComponent`-encoded
and live in the **fragment**, so the token is never in a query string, a server log,
or a Referer. The dashboard shows a confirmation; nothing is connected until the
owner confirms there. Because the site keeps one token, this **replaces** the current
one: a dashboard already using the old token needs to reconnect. The copy-the-token
flow above still works unchanged.

**Revoking.** Press **Revoke** on `/admin/analytics`. The next read answers 401. Also
remove the site from the dashboard's own list.

Three properties are load-bearing:

- **The token never reaches a browser.** The dashboard proxies the call
  server-side; the response carries `Cache-Control: no-store` and no CORS
  headers, so a page cannot call it directly even with the token.
- **No token, no endpoint.** A site that has never issued one answers 401 to
  every request — there is no default and no environment-variable fallback.
- **`/api/stats/summary` is counted by `usageHandler`, not `pageViewsHandler`,**
  like every `/api` route: a dashboard polling every five minutes adds ~300
  billable requests a day to the platform meter and zero page views.

---

## Fail-soft rules

The load function holds three rules, and they're worth preserving if you extend
it:

1. **Fail-soft per block.** Every optional query carries `.catch(() => [])` and
   each panel degrades as a unit. A database missing a migration loses one panel,
   not the dashboard.
2. **No `platform.env.DB`** (local dev without D1) returns a fully-shaped empty
   payload rather than throwing.
3. **The clock is server-authoritative.** `trafficNowHour` is computed once on the
   server and passed down. If the client re-derived it, SSR and hydration would
   disagree across an hour boundary and the chart would flicker.

Chart geometry lives in pure functions in `src/lib/utils/stats-timeseries.ts`
(`fillDailySeries`, `fillHourlySeries`, `buildBarChartGeometry`, …), so
`StatBarChart.svelte` only renders what it is handed and the maths is unit-tested
without a browser. Sparse rows are gap-filled into dense series first — a month
with no rows renders as a zero bar, not a missing one.

### Chart colors

Series colors are `--chart-views`, `--chart-users`, `--chart-content` and
`--chart-usage` in `src/app.css`. Light and dark are **stepped independently
against their own surface**, not flipped, and both were validated for
colorblind separation (deutan/protan/tritan ΔE), lightness band, chroma floor and
contrast. Re-validate if you change one.

---

## Files

| Path                                         | What                                    |
| -------------------------------------------- | --------------------------------------- |
| `migrations/0007_page_view_stats.sql`        | The five page-view counter tables       |
| `migrations/0008_platform_usage.sql`         | The usage meter table                   |
| `migrations/0009_user_can_view_stats.sql`    | The per-admin grant                     |
| `migrations/0030_traffic_class_daily.sql`    | Views by class (human / bots)           |
| `src/lib/utils/traffic-class.ts`             | The bot / likely-bot / human rules      |
| `src/hooks.server.ts`                        | `pageViewsHandler`, `usageHandler`      |
| `src/lib/utils/page-views.ts`                | Bucketing + counter reads/writes        |
| `src/lib/utils/usage.ts`                     | Buffered request counting + projection  |
| `src/lib/utils/stats-timeseries.ts`          | Gap-filling + SVG chart geometry        |
| `src/lib/server/stats-guard.ts`              | Access policy                           |
| `src/lib/server/stats-summary.ts`            | The assembly `/admin` and the API share |
| `src/lib/server/stats-token.ts`              | Stats token: issue, verify, revoke      |
| `src/routes/api/stats/summary/`              | Token-authenticated JSON summary        |
| `src/routes/api/admin/settings/stats-token/` | Owner-only token management             |
| `src/lib/components/StatBarChart.svelte`     | The bar chart                           |
| `src/routes/admin/+page.*`                   | The page (the admin dashboard)          |
| `src/routes/api/stats/viewport/`             | Viewport beacon                         |
| `src/lib/utils/analytics.ts`                 | GA parsing, exclusions, gtag loader     |
| `src/lib/server/analytics-config.ts`         | GA connection in KV                     |
| `src/lib/components/GoogleAnalytics.svelte`  | The optional GA4 tag                    |
| `src/routes/admin/analytics/`                | The connect/pause/disconnect page       |
| `src/routes/api/admin/settings/analytics/`   | Owner-only connection API               |
| `src/routes/api/cron/prune-view-stats/`      | Retention (scheduled by `cron-worker/`) |

---

## Time zones

The dashboard follows the admin time zone (`docs/ADMIN_TIMEZONE.md`). Counters are stored per UTC
hour and UTC day, so only some of it can follow the zone. The platform-usage meter and the
breakdown tables (paths, referrers, countries, audience) stay on UTC days.

## Known limits

- **`signed_in` counts signed-in _views_, not signed-in _visitors_.** There are no
  visitors to count, by design.
- **Bot detection is a set of header rules, not a verdict.** Cheap, and good enough to keep
  the probably-real number honest; it is not adversarial, and a careful scraper passes.
- **Viewport needs JavaScript.** The other four audience dimensions come from
  headers and work without it.
