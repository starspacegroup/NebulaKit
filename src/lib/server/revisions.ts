/**
 * Revision history and undo for admin content (migration 0060).
 *
 * A revision is the whole record as it stood after a change, stored as JSON.
 * Listing, viewing and restoring all work from that snapshot, so history does
 * not depend on the shape of any one content type.
 *
 * Recording is best-effort: a failure here must never block the edit or delete
 * the admin asked for, so it is swallowed (and logged).
 */
import type { D1Database } from '@cloudflare/workers-types';
import { comparable } from '$lib/revision-diff';
import { readSiteSetting, writeSiteSetting } from './site-settings';

export type RevisionEntity = 'product' | 'content_item' | 'redirect';
export type RevisionAction = 'create' | 'update' | 'delete' | 'restore';

export interface Revision {
	id: string;
	entityType: RevisionEntity;
	entityId: string;
	label: string;
	action: RevisionAction;
	snapshot: Record<string, unknown>;
	actor: string | null;
	restoredAt: string | null;
	createdAt: string;
}

interface Row {
	id: string;
	entity_type: string;
	entity_id: string;
	label: string;
	action: string;
	snapshot: string;
	actor: string | null;
	restored_at: string | null;
	created_at: string;
}

/** Each record keeps this many revisions; older ones are dropped on write. */
export const MAX_REVISIONS_PER_ENTITY = 100;

function toRevision(row: Row): Revision {
	let snapshot: Record<string, unknown> = {};
	try {
		const parsed = JSON.parse(row.snapshot);
		if (parsed && typeof parsed === 'object') snapshot = parsed;
	} catch {
		// an unreadable snapshot still lists; restoring it is refused by the caller
	}
	return {
		id: row.id,
		entityType: row.entity_type as RevisionEntity,
		entityId: row.entity_id,
		label: row.label,
		action: row.action as RevisionAction,
		snapshot,
		actor: row.actor,
		restoredAt: row.restored_at,
		createdAt: row.created_at
	};
}

export async function latestRevision(
	db: D1Database,
	entityType: RevisionEntity,
	entityId: string
): Promise<Revision | null> {
	const row = await db
		.prepare(
			`SELECT * FROM revisions WHERE entity_type = ? AND entity_id = ?
			 ORDER BY created_at DESC, rowid DESC LIMIT 1`
		)
		.bind(entityType, entityId)
		.first<Row>();
	return row ? toRevision(row) : null;
}

/**
 * Save a revision. A save that leaves the record exactly as the newest
 * revision has it adds nothing. Returns the new revision's id, or null when
 * nothing was written.
 */
export async function recordRevision(
	db: D1Database,
	input: {
		entityType: RevisionEntity;
		entityId: string;
		label: string;
		action: RevisionAction;
		snapshot: Record<string, unknown>;
		actor?: string | null;
	}
): Promise<string | null> {
	try {
		if (input.action === 'create' || input.action === 'update' || input.action === 'restore') {
			const newest = await latestRevision(db, input.entityType, input.entityId);
			if (
				newest &&
				newest.action !== 'delete' &&
				comparable(newest.snapshot) === comparable(input.snapshot)
			) {
				return null;
			}
		}
		const id = crypto.randomUUID();
		await db
			.prepare(
				`INSERT INTO revisions (id, entity_type, entity_id, label, action, snapshot, actor)
				 VALUES (?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				id,
				input.entityType,
				input.entityId,
				input.label,
				input.action,
				JSON.stringify(input.snapshot),
				input.actor ?? null
			)
			.run();
		await db
			.prepare(
				`DELETE FROM revisions WHERE entity_type = ? AND entity_id = ? AND id NOT IN (
				   SELECT id FROM revisions WHERE entity_type = ? AND entity_id = ?
				   ORDER BY created_at DESC, rowid DESC LIMIT ?)`
			)
			.bind(
				input.entityType,
				input.entityId,
				input.entityType,
				input.entityId,
				MAX_REVISIONS_PER_ENTITY
			)
			.run();
		return id;
	} catch (err) {
		console.error('Failed to record revision:', err);
		return null;
	}
}

/**
 * Called before a change: if the record has no history yet (it predates this
 * feature), keep its current state as the starting point so the first edit can
 * be undone too.
 */
export async function ensureBaseline(
	db: D1Database,
	input: {
		entityType: RevisionEntity;
		entityId: string;
		label: string;
		snapshot: Record<string, unknown>;
	}
): Promise<void> {
	try {
		if (await latestRevision(db, input.entityType, input.entityId)) return;
	} catch {
		return;
	}
	await recordRevision(db, { ...input, action: 'create' });
}

export async function listRevisions(
	db: D1Database,
	entityType: RevisionEntity,
	entityId: string,
	limit = MAX_REVISIONS_PER_ENTITY
): Promise<Revision[]> {
	const { results } = await db
		.prepare(
			`SELECT * FROM revisions WHERE entity_type = ? AND entity_id = ?
			 ORDER BY created_at DESC, rowid DESC LIMIT ?`
		)
		.bind(entityType, entityId, Math.min(Math.max(limit, 1), MAX_REVISIONS_PER_ENTITY))
		.all<Row>();
	return results.map(toRevision);
}

export async function getRevision(db: D1Database, id: string): Promise<Revision | null> {
	const row = await db.prepare('SELECT * FROM revisions WHERE id = ?').bind(id).first<Row>();
	return row ? toRevision(row) : null;
}

/** Deleted records that have not been restored, newest first. */
export async function listDeleted(
	db: D1Database,
	entityType?: RevisionEntity,
	limit = 100
): Promise<Revision[]> {
	const where = entityType ? 'AND entity_type = ?' : '';
	const statement = db.prepare(
		`SELECT * FROM revisions WHERE action = 'delete' AND restored_at IS NULL ${where}
		 ORDER BY created_at DESC, rowid DESC LIMIT ?`
	);
	const { results } = await (
		entityType ? statement.bind(entityType, limit) : statement.bind(limit)
	).all<Row>();
	return results.map(toRevision);
}

/** Take a delete record off the "Recently deleted" list once it is back. */
export async function markRestored(db: D1Database, id: string): Promise<void> {
	await db
		.prepare("UPDATE revisions SET restored_at = datetime('now') WHERE id = ?")
		.bind(id)
		.run();
}

/** Newest revision of the record is a delete that has not been restored. */
export function isUndoableDelete(revision: Revision): boolean {
	return revision.action === 'delete' && revision.restoredAt === null;
}

/** Site setting that switches history on. Off by default: an install changes nothing until asked. */
export const REVISIONS_ENABLED_KEY = 'revisions_enabled';

/** Rows older than this many days are dropped by the daily prune. */
export const REVISION_RETENTION_DAYS = 90;

export async function revisionsEnabled(db: D1Database | undefined): Promise<boolean> {
	return (await readSiteSetting(db, REVISIONS_ENABLED_KEY)) === '1';
}

export async function setRevisionsEnabled(db: D1Database, on: boolean): Promise<void> {
	await writeSiteSetting(db, REVISIONS_ENABLED_KEY, on ? '1' : '0');
}

/**
 * Daily retention: drop revisions past the window. A delete row that was never
 * restored is kept for the same window (it is the undo record), then goes too.
 * Bounded by one statement per run; returns how many rows were removed.
 */
export async function pruneRevisions(
	db: D1Database,
	days = REVISION_RETENTION_DAYS
): Promise<number> {
	try {
		const result = await db
			.prepare(`DELETE FROM revisions WHERE created_at < datetime('now', ?)`)
			.bind(`-${Math.max(1, Math.floor(days))} days`)
			.run();
		return result.meta?.changes ?? 0;
	} catch {
		// Before migration 0060 there is no table: nothing to prune.
		return 0;
	}
}
