/**
 * POST /api/cms/[type]/reorder - save a manual order for items of a type.
 * Body: { itemIds: string[] } in the new order. Only the `cms` permission; the ids must all be
 * items of this type, with no repeats (at most 500 at a time).
 */
import { requirePermission } from '$lib/server/auth-guards';
import { getContentTypeBySlug, reorderContentItems } from '$lib/services/cms';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const MAX_IDS = 500;

export const POST: RequestHandler = async ({ platform, locals, params, request }) => {
	requirePermission(locals, 'cms');
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');

	const contentType = await getContentTypeBySlug(db, params.type);
	if (!contentType) throw error(404, `Content type "${params.type}" not found`);

	const body = (await request.json().catch(() => null)) as { itemIds?: unknown } | null;
	const itemIds = Array.isArray(body?.itemIds)
		? body.itemIds.filter((v): v is string => typeof v === 'string' && v.length > 0)
		: [];
	if (itemIds.length === 0) throw error(400, 'itemIds must contain at least one content item id');
	if (itemIds.length > MAX_IDS)
		throw error(400, `At most ${MAX_IDS} items can be reordered at once`);

	if (!(await reorderContentItems(db, contentType.id, itemIds))) {
		throw error(400, 'Item order could not be updated');
	}
	return json({ success: true });
};
