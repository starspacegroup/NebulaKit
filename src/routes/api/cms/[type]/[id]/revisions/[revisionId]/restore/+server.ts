/** POST /api/cms/[type]/[id]/revisions/[revisionId]/restore - put a saved version back. */
import { requirePermission } from '$lib/server/auth-guards';
import { restoreContentRevision } from '$lib/server/content-history';
import { getRevision } from '$lib/server/revisions';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ platform, locals, params }) => {
	const user = requirePermission(locals, 'cms');
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');
	const revision = await getRevision(db, params.revisionId);
	if (!revision || revision.entityType !== 'content_item' || revision.entityId !== params.id) {
		throw error(404, 'Revision not found');
	}
	const result = await restoreContentRevision(db, params.revisionId, user.id, params.type);
	if (!result.ok) throw error(409, result.error);
	return json({ success: true, itemId: result.itemId, title: result.title });
};
