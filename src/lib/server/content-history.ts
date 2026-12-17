/**
 * CMS items with history: each create and edit is a revision, a delete leaves
 * a snapshot that can be put back, and any revision can be restored.
 *
 * A snapshot holds what an editor controls (title, slug, status, fields, SEO,
 * tags, publish date). It leaves out the timestamp-proof and Wayback columns:
 * those are evidence about the published text and are never rewritten by a
 * restore. Restoring an existing item goes through `updateContentItem`, so the
 * publish locks (`lockedAfterPublish`, `lockTitleAndSlugAfterPublish`) still
 * apply and a locked field cannot be put back to an older value.
 */
import type { D1Database } from '@cloudflare/workers-types';
import type { ContentItemParsed } from '$lib/cms/types';
import { LockedContentError } from '$lib/cms/types';
import { sanitizeRichtextFields } from '$lib/cms/sanitize';
import {
	getContentItem,
	getContentTypeById,
	getItemTags,
	setItemTags,
	updateContentItem
} from '$lib/services/cms';
import {
	ensureBaseline,
	getRevision,
	markRestored,
	recordRevision,
	type RevisionAction
} from './revisions';

export async function contentSnapshot(
	db: D1Database,
	item: ContentItemParsed
): Promise<Record<string, unknown>> {
	let tagIds: string[] = [];
	try {
		tagIds = (await getItemTags(db, item.id)).map((tag) => tag.id);
	} catch {
		// tags are optional; history still works without them
	}
	return {
		contentTypeId: item.contentTypeId,
		slug: item.slug,
		title: item.title,
		status: item.status,
		fields: item.fields,
		seoTitle: item.seoTitle,
		seoDescription: item.seoDescription,
		seoImage: item.seoImage,
		authorId: item.authorId,
		showInCommandPalette: item.showInCommandPalette,
		publishedAt: item.publishedAt,
		createdAt: item.createdAt,
		tagIds
	};
}

/** Save the item's current state as a revision; returns the revision id (null if unchanged). */
export async function recordContentRevision(
	db: D1Database,
	item: ContentItemParsed,
	action: RevisionAction,
	actor?: string | null
): Promise<string | null> {
	return recordRevision(db, {
		entityType: 'content_item',
		entityId: item.id,
		label: item.title,
		action,
		snapshot: await contentSnapshot(db, item),
		actor
	});
}

/**
 * Delete an item and keep a snapshot of it. The snapshot is read first (the
 * tag links go with the row) but written only once the delete went through, so
 * a refused delete leaves no false "recently deleted" entry. Returns the id of
 * the revision that undoes the delete.
 */
export async function deleteContentItemWithHistory(
	db: D1Database,
	item: ContentItemParsed,
	remove: () => Promise<boolean>,
	actor?: string | null
): Promise<{ deleted: boolean; revisionId: string | null }> {
	const snapshot = await contentSnapshot(db, item);
	const deleted = await remove();
	if (!deleted) return { deleted: false, revisionId: null };
	const revisionId = await recordRevision(db, {
		entityType: 'content_item',
		entityId: item.id,
		label: item.title,
		action: 'delete',
		snapshot,
		actor
	});
	return { deleted: true, revisionId };
}

/** Called before an edit so an item that predates history still has a version to go back to. */
export async function ensureContentBaseline(
	db: D1Database,
	item: ContentItemParsed
): Promise<void> {
	await ensureBaseline(db, {
		entityType: 'content_item',
		entityId: item.id,
		label: item.title,
		snapshot: await contentSnapshot(db, item)
	});
}

/**
 * Save an edit. `before` is the item's snapshot taken ahead of the write; it is
 * kept as the first version when the item had no history, so even the first
 * edit can be undone. Nothing is written for an edit that was refused.
 */
export async function recordContentUpdate(
	db: D1Database,
	before: Record<string, unknown>,
	previous: ContentItemParsed,
	updated: ContentItemParsed,
	actor?: string | null
): Promise<void> {
	await ensureBaseline(db, {
		entityType: 'content_item',
		entityId: previous.id,
		label: previous.title,
		snapshot: before
	});
	await recordContentRevision(db, updated, 'update', actor);
}

export type ContentRestoreResult =
	| { ok: true; itemId: string; title: string; typeSlug: string | null }
	| { ok: false; error: string };

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/**
 * `typeSlug` is the route's content type; the item must belong to it, so a
 * revision id cannot be used to write into another type.
 */
export async function restoreContentRevision(
	db: D1Database,
	revisionId: string,
	actor: string | null,
	typeSlug?: string
): Promise<ContentRestoreResult> {
	const revision = await getRevision(db, revisionId);
	if (!revision || revision.entityType !== 'content_item') {
		return { ok: false, error: 'That revision no longer exists.' };
	}
	const snap = revision.snapshot;
	const typeRow = await db
		.prepare('SELECT slug FROM content_types WHERE id = ?')
		.bind(snap.contentTypeId)
		.first<{ slug: string }>();
	if (!typeRow) return { ok: false, error: 'The content type for this item no longer exists.' };
	if (typeSlug && typeRow.slug !== typeSlug) {
		return { ok: false, error: 'That revision belongs to a different content type.' };
	}
	const title = str(snap.title);
	const slug = str(snap.slug);
	if (!title || !slug) return { ok: false, error: 'That revision cannot be restored.' };
	const tagIds = Array.isArray(snap.tagIds)
		? snap.tagIds.filter((t): t is string => typeof t === 'string')
		: [];
	// Sanitized again on the way back: a snapshot is stored data, not trusted markup.
	const contentType = await getContentTypeById(db, String(snap.contentTypeId));
	const rawFields =
		snap.fields && typeof snap.fields === 'object' ? (snap.fields as Record<string, unknown>) : {};
	const fields = contentType ? sanitizeRichtextFields(rawFields, contentType.fields) : rawFields;

	const existing = await getContentItem(db, revision.entityId);
	try {
		if (existing) {
			await ensureContentBaseline(db, existing);
			const restored = await updateContentItem(
				db,
				revision.entityId,
				{
					title,
					slug,
					status: (str(snap.status) as ContentItemParsed['status']) ?? existing.status,
					fields,
					seoTitle: str(snap.seoTitle) ?? '',
					seoDescription: str(snap.seoDescription) ?? '',
					seoImage: str(snap.seoImage) ?? '',
					showInCommandPalette: snap.showInCommandPalette !== false,
					tagIds
				},
				actor ?? undefined
			);
			if (!restored) return { ok: false, error: 'The item could not be restored.' };
			if (revision.action === 'delete') await markRestored(db, revision.id);
			await recordContentRevision(db, restored, 'restore', actor);
			return { ok: true, itemId: restored.id, title: restored.title, typeSlug: typeRow.slug };
		}

		// The item was deleted: write it back under its old id.
		const taken = await db
			.prepare('SELECT id FROM content_items WHERE content_type_id = ? AND slug = ?')
			.bind(snap.contentTypeId, slug)
			.first();
		if (taken) {
			return {
				ok: false,
				error: 'Another item now uses that address (slug), so this one cannot be restored as is.'
			};
		}
		const authorOk = snap.authorId
			? await db.prepare('SELECT id FROM users WHERE id = ?').bind(snap.authorId).first()
			: null;
		await db
			.prepare(
				`INSERT INTO content_items
				 (id, content_type_id, slug, title, status, fields, seo_title, seo_description, seo_image,
				  author_id, show_in_command_palette, published_at, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`
			)
			.bind(
				revision.entityId,
				snap.contentTypeId,
				slug,
				title,
				str(snap.status) ?? 'draft',
				JSON.stringify(fields),
				str(snap.seoTitle),
				str(snap.seoDescription),
				str(snap.seoImage),
				authorOk ? str(snap.authorId) : null,
				snap.showInCommandPalette === false ? 0 : 1,
				str(snap.publishedAt),
				str(snap.createdAt)
			)
			.run();
		const validTags: string[] = [];
		for (const id of tagIds) {
			const tag = await db.prepare('SELECT id FROM content_tags WHERE id = ?').bind(id).first();
			if (tag) validTags.push(id);
		}
		if (validTags.length) await setItemTags(db, revision.entityId, validTags);
		const back = await getContentItem(db, revision.entityId);
		if (!back) return { ok: false, error: 'The item could not be restored.' };
		if (revision.action === 'delete') await markRestored(db, revision.id);
		await recordContentRevision(db, back, 'restore', actor);
		return { ok: true, itemId: back.id, title: back.title, typeSlug: typeRow.slug };
	} catch (err) {
		if (err instanceof LockedContentError) return { ok: false, error: err.message };
		throw err;
	}
}
