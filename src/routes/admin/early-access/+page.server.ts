import { error } from '@sveltejs/kit';
import { requirePermission } from '$lib/server/auth-guards';
import { isPiiRevealed, maskEmail, PII_REVEAL_COOKIE } from '$lib/server/pii-mask';
import { countEarlyAccessSignups, listEarlyAccessSignups } from '$lib/services/early-access';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 50;

export const load: PageServerLoad = async ({ locals, platform, url, cookies }) => {
	const user = requirePermission(locals, 'contact');
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');

	const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
	const [rows, total] = await Promise.all([
		listEarlyAccessSignups(db, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
		countEarlyAccessSignups(db)
	]);
	const revealed = isPiiRevealed(user, cookies.get(PII_REVEAL_COOKIE));
	return {
		signups: rows.map((r) => ({ ...r, email: revealed ? r.email : maskEmail(r.email) })),
		total,
		page,
		totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
		revealed
	};
};
