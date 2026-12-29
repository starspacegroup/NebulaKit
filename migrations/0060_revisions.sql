-- Revision history and "Recently deleted" undo for products, CMS items and redirects.
--
-- One row per saved state of a record; `snapshot` is the whole record as JSON so any
-- row can be read and put back without knowing the record's current shape.
--
--   action       create | update | delete | restore
--                A delete row is the undo record: the live row is really gone and the
--                snapshot is what Restore writes back. `restored_at` is set once that
--                happened, so it leaves the Recently deleted list.
--   actor        the admin's user id from the session; NULL for API-key writes.
--
-- Opt-in: nothing is written until an admin turns on `revisions_enabled` in
-- site_settings (admin/trash). Bounded: at most 100 rows per record on write, and the
-- daily prune job drops rows older than the retention window.

CREATE TABLE IF NOT EXISTS revisions (
	id TEXT PRIMARY KEY,
	entity_type TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	label TEXT NOT NULL,
	action TEXT NOT NULL,
	snapshot TEXT NOT NULL,
	actor TEXT,
	restored_at TEXT,
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_revisions_entity
	ON revisions (entity_type, entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_revisions_deleted
	ON revisions (action, restored_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_revisions_created
	ON revisions (created_at);
