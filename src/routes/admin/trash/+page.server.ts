import { error, fail } from '@sveltejs/kit';
import { can } from '$lib/access/permissions';
import { requireAdmin, requireOwner } from '$lib/server/auth-guards';
import { restoreContentRevision } from '$lib/server/content-history';
import { restoreProductRevision } from '$lib/server/product-history';
import { restoreRedirectRevision } from '$lib/server/redirect-history';
import {
	getRevision,
	listDeleted,
	REVISION_RETENTION_DAYS,
	revisionsEnabled,
	setRevisionsEnabled
} from '$lib/server/revisions';
import type { Actions, PageServerLoad } from './$types';

/**
 * /admin/trash - everything an admin deleted that can still be put back.
 *
 * A row shows only if this admin holds the area it belongs to: products need
 * `shop`, redirects `pages`, content `cms`. Restoring checks the same. History
 * is opt-in; the owner switches it on here.
 */
function database(platform: App.Platform | undefined) {
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The site database is not available');
	return db;
}

const AREA = { product: 'shop', content_item: 'cms', redirect: 'pages' } as const;

export const load: PageServerLoad = async ({ locals, platform }) => {
	const user = requireAdmin(locals);
	const db = database(platform);
	const enabled = await revisionsEnabled(db);
	let deleted: Awaited<ReturnType<typeof listDeleted>> = [];
	try {
		deleted = await listDeleted(db);
	} catch {
		// the table arrives with migration 0060; before it, nothing is listed
	}
	return {
		enabled,
		canToggle: Boolean(user.isOwner || user.isSuperAdmin),
		retentionDays: REVISION_RETENTION_DAYS,
		items: deleted
			.filter((r) => can(user, AREA[r.entityType]))
			.map((r) => ({ id: r.id, kind: r.entityType, label: r.label, deletedAt: r.createdAt }))
	};
};

export const actions: Actions = {
	toggle: async ({ locals, platform, request }) => {
		requireOwner(locals);
		const on = (await request.formData()).get('enabled') === '1';
		await setRevisionsEnabled(database(platform), on);
		return { message: on ? 'History is on.' : 'History is off. Saved history is kept.' };
	},

	restore: async ({ locals, platform, request }) => {
		const user = requireAdmin(locals);
		const db = database(platform);
		const revisionId = String((await request.formData()).get('revision') ?? '');
		const revision = await getRevision(db, revisionId);
		if (!revision || revision.action !== 'delete' || revision.restoredAt) {
			return fail(404, { problem: 'That item is no longer in Recently deleted.' });
		}
		const needed = AREA[revision.entityType];
		if (!can(user, needed)) throw error(403, 'You do not have access to restore this.');

		if (revision.entityType === 'product') {
			const result = await restoreProductRevision(db, revisionId, user.id);
			return result.ok
				? { message: `Restored ${result.name}.` }
				: fail(409, { problem: result.error });
		}
		if (revision.entityType === 'content_item') {
			const result = await restoreContentRevision(db, revisionId, user.id);
			return result.ok
				? { message: `Restored ${result.title}.` }
				: fail(409, { problem: result.error });
		}
		const result = await restoreRedirectRevision(
			db,
			revisionId,
			platform?.env?.REDIRECT_ALLOWED_HOSTS,
			user.id
		);
		return result.ok
			? { message: `Restored ${result.label}.` }
			: fail(409, { problem: result.error });
	}
};
