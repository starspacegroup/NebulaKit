# Database identity check

Guards against a site bound to another app's D1 (the shared-resource incident in
`docs/CLOUDFLARE_SETUP.md`). Idea from `davis9001.dev`'s `database-identity.ts`; adapted so it needs no
migration and no app-specific constant.

Opt in with `DATABASE_APP_ID` (a Pages variable; any stable string, such as the site slug).

- First request on an unclaimed database: writes `site_settings.database_app_id` (insert-or-ignore,
  then re-read, so two isolates racing cannot both win) and logs that it claimed it.
- Later requests: compare. Equal is cached per isolate (a `WeakSet` on the binding). Different is a
  503 on every route except `/api/health`, with both ids in the log. A mismatch is never cached.
- Unset: nothing is checked; one `console.error` per isolate says so.
- D1 read/write failure (down, `site_settings` not migrated): fail open, not cached, retried next request.

Limit: it detects a _wrong_ binding only once some app has claimed the database. If the first request
after setting the variable already reaches the wrong database, that database is claimed for this app;
check the first deploy (`bun run check:bindings`, `/api/health`). Pure rule: `decideIdentity`,
property-tested in `tests/unit/database-identity.test.ts`.
