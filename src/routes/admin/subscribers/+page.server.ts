import { error } from '@sveltejs/kit';
import { requireOwner, requirePermission } from '$lib/server/auth-guards';
import { isPiiRevealed, maskEmail, maskName, PII_REVEAL_COOKIE } from '$lib/server/pii-mask';
import {
	countSubscribers,
	listSubscribers,
	setSubscribersEnabled,
	subscribersEnabled
} from '$lib/server/subscribers';
import type { Actions, PageServerLoad } from './$types';

const PAGE_SIZE = 50;

/** /admin/subscribers: the NewsletterSignup list. Masked unless PII reveal is on; the owner switches it on. */
export const load: PageServerLoad = async ({ locals, platform, url, cookies }) => {
	const user = requirePermission(locals, 'contact');
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');
	const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
	const revealed = isPiiRevealed(user, cookies.get(PII_REVEAL_COOKIE));
	const [rows, counts, enabled] = await Promise.all([
		listSubscribers(db, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }).catch(() => []),
		countSubscribers(db).catch(() => ({ total: 0, active: 0 })),
		subscribersEnabled(db)
	]);
	return {
		enabled,
		canToggle: Boolean(user.isOwner || user.isSuperAdmin),
		subscribers: rows.map((r) => ({
			...r,
			email: revealed ? r.email : maskEmail(r.email),
			name: revealed ? r.name : r.name ? maskName(r.name) : null
		})),
		...counts,
		page,
		totalPages: Math.max(1, Math.ceil(counts.total / PAGE_SIZE)),
		revealed
	};
};

export const actions: Actions = {
	toggle: async ({ locals, platform, request }) => {
		requireOwner(locals);
		const db = platform?.env?.DB;
		if (!db) throw error(500, 'Database not available');
		const on = (await request.formData()).get('enabled') === '1';
		await setSubscribersEnabled(db, on);
		return { message: on ? 'The signup form is on.' : 'The signup form is off.' };
	}
};
