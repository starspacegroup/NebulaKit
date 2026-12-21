/**
 * CMS Single Content Item API
 *
 * GET    /api/cms/[type]/[id] - Get a single item
 * PUT    /api/cms/[type]/[id] - Update an item
 * DELETE /api/cms/[type]/[id] - Delete an item
 */
import { invalidateLayoutChrome } from '$lib/server/layout-chrome';
import { describeContentLoss, detectContentLoss } from '$lib/cms/content-loss';
import { sanitizeRichtextFields } from '$lib/cms/sanitize';
import { startGoLiveProof } from '$lib/cms/go-live';
import { dateHasArrived, isLiveItem } from '$lib/cms/schedule';
import { LockedContentError } from '$lib/cms/types';
import { getContentTypeRoutePrefix } from '$lib/cms/utils';
import { runTimestampProofJob } from '$lib/content-proof/proof-job';
import {
	deleteContentItem,
	getContentItem,
	getContentTypeBySlug,
	getItemTags,
	updateContentItem
} from '$lib/services/cms';
import { requirePermission } from '$lib/server/auth-guards';
import {
	contentSnapshot,
	deleteContentItemWithHistory,
	recordContentUpdate
} from '$lib/server/content-history';
import { revisionsEnabled } from '$lib/server/revisions';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ platform, locals, params }) => {
	requirePermission(locals, 'cms');

	const db = platform?.env?.DB;
	if (!db) {
		throw error(500, 'Database not available');
	}

	try {
		const contentType = await getContentTypeBySlug(db, params.type);
		if (!contentType) {
			throw error(404, `Content type "${params.type}" not found`);
		}
		const item = await getContentItem(db, params.id);
		if (!item || item.contentTypeId !== contentType.id) {
			throw error(404, 'Content item not found');
		}

		// Attach assigned tags so editors can round-trip them. Best-effort:
		// a tag lookup failure must not break loading the item itself.
		try {
			(item as typeof item & { tags?: unknown }).tags = await getItemTags(db, params.id);
		} catch {
			// tags are optional
		}

		return json({ item });
	} catch (err: any) {
		if (err?.status) throw err;
		console.error('Failed to get content item:', err);
		throw error(500, 'Failed to get content item');
	}
};

export const PUT: RequestHandler = async ({ platform, locals, params, request, url }) => {
	const user = requirePermission(locals, 'cms');

	const db = platform?.env?.DB;
	if (!db) {
		throw error(500, 'Database not available');
	}

	try {
		const contentType = await getContentTypeBySlug(db, params.type);
		if (!contentType) {
			throw error(404, `Content type "${params.type}" not found`);
		}

		// Read before writing: the proof job fires only on the FIRST publish,
		// which we can only detect by comparing against the prior state.
		const existing = await getContentItem(db, params.id);
		if (!existing) {
			throw error(404, 'Content item not found');
		}

		if (existing.contentTypeId !== contentType.id) {
			throw error(404, 'Content item not found');
		}
		const history = await revisionsEnabled(db);
		const before = history ? await contentSnapshot(db, existing) : null;
		const body = await request.json();
		const fields = body.fields
			? sanitizeRichtextFields(body.fields, contentType.fields)
			: undefined;

		// The editor can flatten an svg, figure or table into prose and still report
		// success. Refuse a save that loses one unless the caller confirms it.
		if (fields && body.allowContentLoss !== true) {
			const losses = detectContentLoss(existing.fields, fields, contentType.fields);
			if (losses.length > 0) throw error(409, describeContentLoss(losses));
		}

		const item = await updateContentItem(
			db,
			params.id,
			{
				title: body.title,
				slug: body.slug,
				status: body.status,
				fields,
				seoTitle: body.seoTitle,
				seoDescription: body.seoDescription,
				seoImage: body.seoImage,
				showInCommandPalette: body.showInCommandPalette,
				publishedAt: body.publishedAt,
				tagIds: body.tagIds
			},
			// Provenance actor comes from the session, never the request body.
			user.id
		);

		if (!item) {
			throw error(404, 'Content item not found');
		}
		if (before) await recordContentUpdate(db, before, existing, item, user.id);

		// First time live: it had no date, or its date was still ahead before this save.
		const wasLive = Boolean(existing.publishedAt) && dateHasArrived(existing.publishedAt);
		if (!wasLive && isLiveItem(item) && contentType.settings.enableTimestampProof) {
			const publicUrl = `${url.origin}${getContentTypeRoutePrefix(contentType)}/${item.slug}`;
			platform?.context?.waitUntil(startGoLiveProof(db, item, publicUrl, runTimestampProofJob));
		}

		await invalidateLayoutChrome();
		return json({ item });
	} catch (err: any) {
		if (err instanceof LockedContentError) throw error(400, err.message);
		if (err?.name === 'CmsFieldValidationError') throw error(400, err.message);
		if (err?.status) throw err;
		console.error('Failed to update content item:', err);
		throw error(500, 'Failed to update content item');
	}
};

export const DELETE: RequestHandler = async ({ platform, locals, params }) => {
	const user = requirePermission(locals, 'cms');

	const db = platform?.env?.DB;
	if (!db) {
		throw error(500, 'Database not available');
	}

	try {
		const contentType = await getContentTypeBySlug(db, params.type);
		if (!contentType) {
			throw error(404, `Content type "${params.type}" not found`);
		}
		const existing = await getContentItem(db, params.id);
		if (!existing || existing.contentTypeId !== contentType.id) {
			throw error(404, 'Content item not found');
		}
		const deleted = (await revisionsEnabled(db))
			? (
					await deleteContentItemWithHistory(
						db,
						existing,
						() => deleteContentItem(db, params.id),
						user.id
					)
				).deleted
			: await deleteContentItem(db, params.id);
		if (!deleted) {
			throw error(404, 'Content item not found');
		}

		await invalidateLayoutChrome();
		return json({ success: true });
	} catch (err: any) {
		if (err instanceof LockedContentError) throw error(400, err.message);
		if (err?.status) throw err;
		console.error('Failed to delete content item:', err);
		throw error(500, 'Failed to delete content item');
	}
};
