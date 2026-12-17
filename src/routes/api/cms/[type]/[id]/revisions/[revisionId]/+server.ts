/** GET /api/cms/[type]/[id]/revisions/[revisionId] - one saved version, with its fields. */
import { requirePermission } from '$lib/server/auth-guards';
import { getRevision } from '$lib/server/revisions';
import { getContentTypeBySlug } from '$lib/services/cms';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ platform, locals, params }) => {
	requirePermission(locals, 'cms');
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');
	const type = await getContentTypeBySlug(db, params.type);
	const revision = await getRevision(db, params.revisionId);
	if (
		!type ||
		!revision ||
		revision.entityType !== 'content_item' ||
		revision.entityId !== params.id ||
		revision.snapshot.contentTypeId !== type.id
	) {
		throw error(404, 'Revision not found');
	}
	return json({
		revision: {
			id: revision.id,
			action: revision.action,
			title: revision.label,
			createdAt: revision.createdAt,
			actor: revision.actor,
			fields: revision.snapshot.fields ?? {}
		}
	});
};
