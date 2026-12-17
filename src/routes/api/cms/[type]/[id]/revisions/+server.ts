/**
 * GET /api/cms/[type]/[id]/revisions - the saved versions of a content item, newest first.
 * Empty until an admin turns history on (admin/trash). Summaries only; open one for its fields.
 */
import { changedFields } from '$lib/revision-diff';
import { getContentItem, getContentTypeBySlug } from '$lib/services/cms';
import { requirePermission } from '$lib/server/auth-guards';
import { listRevisions } from '$lib/server/revisions';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ platform, locals, params }) => {
	requirePermission(locals, 'cms');
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');
	const type = await getContentTypeBySlug(db, params.type);
	if (!type) throw error(404, `Content type "${params.type}" not found`);
	// The item may be deleted (its history is still readable), but a live item must match the type.
	const item = await getContentItem(db, params.id);
	if (item && item.contentTypeId !== type.id) throw error(404, 'Content item not found');
	const revisions = await listRevisions(db, 'content_item', params.id);
	return json({
		revisions: revisions
			.filter((r) => r.snapshot.contentTypeId === type.id)
			.map((r, i, all) => ({
				id: r.id,
				action: r.action,
				title: r.label,
				createdAt: r.createdAt,
				actor: r.actor,
				changed: changedFields(r.snapshot, all[i + 1]?.snapshot ?? null)
			}))
	});
};
