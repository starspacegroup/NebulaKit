# Revision history and Recently deleted

Opt-in. Until the owner turns it on at `/admin/trash`, nothing is recorded and every handler behaves as before.

- Table: `revisions` (migration `0060_revisions.sql`). One row per saved state: `entity_type` (`product`, `content_item`, `redirect`), `entity_id`, `action` (`create`, `update`, `delete`, `restore`), a JSON `snapshot`, the `actor` from the session, and `restored_at` for a delete that was put back.
- Code: `src/lib/server/revisions.ts` (store, setting, prune), `product-history.ts`, `content-history.ts`, `redirect-history.ts` (wrappers and restore), `src/lib/revision-diff.ts` (which fields changed).
- Deletes stay real deletes. The snapshot is the undo record, so no public query needs a `deleted_at` filter.
- A save that leaves the record unchanged adds no row. A record that predates history gets a baseline row before its first edit.
- Restore: product (recreated under its old id; a taken slug is refused), CMS item (goes through `updateContentItem`, so publish locks hold; rich text is sanitized again; a taken slug is refused), redirect (same validation and loop check as a new redirect).
- Permissions: products `shop`, CMS `cms`, redirects `pages`, checked on list and on restore. Only the owner switches history on or off.
- Retention: 100 rows per record on write; the daily `prune-audit` job deletes rows older than 90 days (`REVISION_RETENTION_DAYS`).
- Content type slug is checked on the CMS revision routes, so a revision id cannot write into another type.
- Tests: `tests/unit/revisions.test.ts`.
