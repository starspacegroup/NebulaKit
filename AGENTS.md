# NebulaKit Rules

These are the canonical rules for coding agents.

Before you edit a file, do these steps:

1. Read `tasks/goals.md` and `tasks/todo.md`.
2. Read the current code and tests.
3. Run `git status --short --branch`.

Changes that exist before you start belong to the user. Do not discard them. Do not rewrite them. Do
not stage them. Use Bun for all commands. `CLAUDE.md` has the command list, the repository map, and
the architecture.

## Guides

Before you build or change a feature, read https://guides.starspace.group/llms.txt. If a guide
applies, follow its "Must" list and say which guides you used.

## Release Rules

- Write focused tests for every feature, fix, and refactor. `bun run test:coverage` must keep lines,
  functions, branches, and statements at 95% or higher. Never lower the threshold to make a test
  pass.
- Migrations that are already on `main` are immutable. Add the next sequential migration. Run the
  local D1 migration gate. Add migration-sensitive tests. See `migrations/README.md`.
- Use theme tokens from `src/app.css`. Do not hardcode colors. Add the light value and the dark value
  together. Run contrast validation. See `docs/THEME_SYSTEM.md`.
- Every `padding`, `margin`, and `gap` takes its length from the `--spacing-*` scale in
  `src/app.css`. Do not write a fixed `px` or `rem` length. `bun run fix:spacing` snaps old values
  to the nearest token. `bun run validate:spacing` and `tests/unit/spacing-guard.test.ts` fail on any
  that remain. A line that must keep a fixed length carries `spacing-ok: <reason>`. Add each new
  static page to `ROUTES` in `tests/e2e/spacing.test.ts`: it fails when a page scrolls sideways,
  text touches the viewport edge, or text overlaps text at 360, 768, and 1280 px. See
  `docs/THEME_SYSTEM.md`.
- Code samples use `CodeBlock` from `$lib/ui`, never a bare `<pre>`. Its colours are the `--code-*`
  tokens; add a new token kind in the light and dark theme together. See `docs/UI_KIT.md`.
- Accessibility target is WCAG 2.2 AA. A new page is audited automatically; every route is audited,
  sampled, or excluded with a reason (`tests/a11y/routes.ts`). `bun run test:a11y` (axe, light and
  dark, 1280 and 375 px) allows zero violations, and `bun run check` fails on any Svelte a11y
  warning. A waiver goes in `tests/a11y/allowlist.ts` or `tests/a11y/svelte-ignores.ts` with a reason.
  Add a state (dialog, menu, form error) to `tests/e2e/accessibility-states.test.ts`. Automation
  finds only part of WCAG: run the manual checklist. See `docs/ACCESSIBILITY.md`.
- Put logs, generated analysis, debug traces, and temporary files in the ignored `.llm-outputs/`
  directory.
- NebulaKit is a starter template. People create apps from it with "Use this template". Keep the
  customization path working: `bun run customize`, `CUSTOMIZE.md`, `INITIAL_CUSTOMIZATION_STATUS.md`,
  and `docs/INITIAL_CUSTOMIZATION.md`. Keep the branding ledger accurate. Do not delete it.
- Keep the complete set of logo-derived install files: the Apple touch icon, the 192 and 512 manifest
  icons, `site.webmanifest`, the light and dark tab favicons, and their declarations in
  `src/app.html`. Installed-app icons are static. Only the tab favicons change with the theme.
- Update `/documentation` and its focused test in the same change when you change any of these
  user-visible items: route, setup step, command, binding, environment variable, integration,
  shortcut, or admin page. An internal refactor does not need this update.
  `tests/unit/documentation-drift.test.ts` fails when a route, script, or binding has no mention on
  the page. Add each new section to the `groups` list in the page script.
- Keep these surfaces accurate: robots, sitemap, API catalog, agent skills, `auth.md`, Markdown
  negotiation, and WebMCP. Add each public page to `SITEMAP_ROUTES`, or exclude it explicitly.
- **Never list unpublished content.** Drafts and future-dated (scheduled) items stay out of the
  sitemap, feeds, `llms.txt`, menus, search, lists and public APIs. A scheduled item has
  `status = 'published'`, so every public query must also use `liveSql()` from
  `src/lib/cms/schedule.ts`. `tests/unit/cms-no-unpublished-leak.test.ts` enforces this.
  NebulaKit is an OAuth client. It is not an OAuth server and not an MCP server. Keep the folder name
  `[x+2e]well-known`. The escape keeps the folder in the TypeScript build.
- A screenshot of another website ships as a pair: one capture in the light mode of that site and one
  capture in its dark mode. Show the capture that matches the current theme of this page. Switch on
  `[data-theme='dark']` on `<html>`. Do not switch on `prefers-color-scheme`. The user toggle
  overrides the operating system. After a toggle, `<picture media="(prefers-color-scheme: dark)">`
  shows the wrong capture. Give both images the same size and the same `alt` text. If the site has
  only one mode, say this beside the single image.
- A page uses the viewport. Give its root `class="page-fill"` (width up to
  `--layout-page-max-width`, gutter `--layout-gutter`) and spread the content over columns with
  `.fit-grid` (cards) or `.split` (a main column and a side column). Do not put a `max-width` on a page
  root. Only running text keeps a measure (`--layout-prose-max-width`), and a single-purpose card
  (sign in, reset) stays narrow: list it in `NARROW_ON_PURPOSE` in `tests/unit/layout-width.test.ts`
  with the reason. Look at the page at 2560 px wide, not only at phone width. See
  `docs/THEME_SYSTEM.md` "Layout Widths".

## Security Boundaries

- Do not trust profile, role, ownership, linking, or authorization state from request bodies or client
  cookies. Production sessions are opaque and revocable. Reload identity and privileges from D1 on
  every request.
- When D1, KV, a required secret, or the provider configuration is unavailable, authentication must
  fail closed.
- OAuth state expires, works one time, is stored on the server, and is bound to the session for
  account linking. Keep the atomic consumption. Reject a replay, a provider mismatch, and an open
  redirect.
- Reuse `src/lib/server/auth-guards.ts`. Hidden UI is not authorization. Guard every server load and
  every API handler. An owner-only operation must not accept an ordinary admin.
- Sanitize CMS rich text on every create and every update, before you store it. Sanitize it again at
  the render boundary, for legacy rows. Keep URL validation and embed validation canonical. Never
  give unsanitized CMS content to `{@html}`.
- Never trust an amount from the client. The server computes prices, discounts, tax, shipping, totals,
  and currency from the catalog and the site settings. The amount of a PaymentIntent is the total of
  the order. Only the signed and deduplicated Stripe webhook marks an order paid. See
  `docs/CHECKOUT.md`. The money core is proved in `dafny/PaymentCore.dfy`.
- Minimize PII in APIs and logs. A reveal of PII must be explicit, audited, short-lived, and
  owner-only.
- Every write that authenticates by the session cookie is refused unless it is same-origin
  (`originGuardHandler`, `src/lib/server/origin-guard.ts`). Do not add a route-level opt-out. A new
  machine caller (webhook, cron) goes in `ORIGIN_EXEMPT_PREFIXES` and must not read `locals.user`.
  `tests/unit/origin-guard.test.ts` enforces both.
- Parameterize D1 statements. Never put user input into SQL, HTML, redirects, headers, or provider
  requests.
- Never print, commit, or copy credentials, tokens, secrets, `.dev.vars`, or real Cloudflare resource
  IDs. The binding IDs in the repository stay as placeholders. Provision with `bun run setup:cf`.

## Load-Bearing Invariants

- Name a `static/` file with `asset()` from `$lib/asset`, never by bare path (`docs/CACHING.md`).
- Runtime bindings come from `event.platform.env`. Do not assume a writable filesystem, global
  bindings, or a long-lived process.
- Keep `sequence(usageHandler, agentDiscoveryHandler, authHandler, pageViewsHandler)` in
  `src/hooks.server.ts`, with `auditHandler` immediately before `authHandler`. Accounting and
  identity depend on this order.
- The CMS is registry-driven through `src/lib/cms/registry.ts`. Do not add parallel content routes.
  Do not put `.svelte` imports in `src/lib/cms/embeds/manifest.ts`.
- Keep `src/lib/site.config.ts` free of dependencies. Vite and Playwright import it directly.
- Credential and secret inputs take their `id` and `name` from `fieldName()` in
  `src/lib/utils/form-fields.ts`. This function adds `site.slug` as a prefix. A bare identifier lets
  a password manager that matches on host offer the credentials of another site. The host can be
  `localhost` or a sibling subdomain. The fields are unique only when the slug belongs to the
  downstream app. `bun run customize` sets the slug and sets `credential_fields_unique` in the
  branding ledger. Keep the standard `autocomplete` tokens. `tests/unit/auth-field-names.test.ts`
  fails when a credential route has a hardcoded `id`, `name`, or `for`.
- Match the Svelte syntax of the surrounding code. Change it only for a tested Svelte 5 migration that
  is explicitly in scope.
- The hero decoration in `src/routes/+page.svelte` animates `transform` and `opacity` only. One
  `filter: blur()` on `.nebula-waves-svg` softens its nebula SVG. Do not put a filter on each path.
  Both rules are load-bearing. A `border-radius` in `@keyframes blob-float` repaints two blurred
  500x600 elements in every frame. `preserveAspectRatio="slice"` scales the 400-unit viewBox about 4
  times, so a `stdDeviation` of 40 on a path becomes a blur kernel of about 160px. Each of these
  faults alone added about 10 seconds of total blocking time. The Lighthouse score fell from 100 to 60.
- Admin dates and times use the helpers in `src/lib/utils/timezone.ts` (`formatDate`, `formatTime`,
  `formatDateTime`, `dayKey`). Use the zone from `data.timeZone` in the admin layout. Admin numbers use
  `formatNumber`. A bare `toLocaleString()` call uses the zone and locale of the machine. It shows the
  wrong clock and causes a hydration mismatch. `tests/unit/admin-timezone.test.ts` fails on a bare call
  in `src/routes/admin` or `src/lib/components/admin`. The `tz` cookie is untrusted input. Only
  `resolveTimeZone` may read it. See `docs/ADMIN_TIMEZONE.md`.
- Product data that goes to Google (the feed, the JSON-LD, the Merchant API sync) is validated and built
  in one pure module: `packages/commerce/src/google-listing.ts`. Do not add a second set of rules in a
  route, a component, or a renderer. The price on the page, in the JSON-LD, in the feed, and in the cart
  must be one number: take it from `priceNow`. `tests/unit/google-markup.test.ts` fails if they
  disagree. See `docs/GOOGLE_LISTINGS.md`.
- Staging is a second Pages project with its own D1 and KV (`docs/STAGING.md`). Never deploy it with
  `wrangler pages deploy --config`: Pages ignores it and reads the live `wrangler.toml`. Use
  `bun run deploy:staging`; `scripts/lib/staging.mjs` refuses any staging config that shares an id with
  production. `wrangler.staging.toml` holds real ids and stays out of git.
- Add a dependency only when its security, runtime, bundle, and maintenance costs are justified.

## Verification

Run focused tests while you work. For source changes, finish with these steps:

1. `bun run check`
2. The full coverage run
3. Prettier on the files you touched
4. `git diff --check`

Add security, migration, E2E, contrast, or documentation gates when your change touches those
surfaces.

`bun run build:ci` compiles with placeholder bindings only. Do not report any of these items as
passing unless you observed the exact evidence: production bindings, deployment, live OAuth, hosted
CI, or external scans.

Keep changes in scope. Do not edit the generated `.svelte-kit/`, `build/`, `coverage/`, or
Playwright artifacts. Never stage the whole repository. When the text and the behavior disagree,
verify the behavior and fix the tested contract. A fix in shared history (Guides, nabu, or
sortalizer) needs a separate audit.

_Add a rule only for a verified failure mode that is not obvious._

## Routing And Downstream Rules

- A link to a server route (a `+server.ts` redirect, an OAuth start, a file download) carries
  `data-sveltekit-reload`. After hydration the client router matches a plain link against the
  `[contentType]/[slug]` catch-all, fetches its `__data.json`, gets a 404, and shows Not Found while
  the server route never runs. A `<form>` post and `window.location.assign()` are not affected. A
  link under `/api/` does not reach the catch-all, but add the attribute to any other path.
  Found in Arizona (commit `b44d5b0`, the "Continue with Discord" link).
- A downstream app keeps its own code in named folders (for example `src/lib/server/<app>/` and
  `src/routes/admin/<app>/`) and numbers its migrations from `1000`. Template migrations count up
  from `0001`, so a template release can never take a number the app already used. Do not edit the
  template's other files for the app; change them in the template and merge. AmmouraKit does this:
  see its `AGENTS.md` and `docs/KIT_BUGS.md`.
