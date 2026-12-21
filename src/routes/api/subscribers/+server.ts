import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requirePermission } from '$lib/server/auth-guards';
import { isPiiRevealed, maskEmail, maskName, PII_REVEAL_COOKIE } from '$lib/server/pii-mask';
import { countSubscribers, listSubscribers, unsubscribeUrl } from '$lib/server/subscribers';
import { csvCell } from '$lib/utils/early-access-validation';

/**
 * Admin: the collected list. Names and addresses are masked unless the signed-in user may reveal
 * PII AND has reveal switched on. `?format=csv` follows the same rule: it is a file of raw
 * addresses (and unsubscribe links), so it is refused (403) while the list would be masked.
 */
export const GET: RequestHandler = async ({ locals, platform, url, cookies }) => {
	const user = requirePermission(locals, 'contact');
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');
	const revealed = isPiiRevealed(user, cookies.get(PII_REVEAL_COOKIE));

	if (url.searchParams.get('format') === 'csv') {
		if (!revealed) throw error(403, 'Turn on PII reveal (owner only) to export addresses.');
		const rows = await listSubscribers(db, { limit: 10000, offset: 0, withToken: true });
		const lines = rows.map((r) =>
			[
				r.createdAt,
				r.email,
				r.name,
				r.source,
				r.unsubscribedAt,
				unsubscribeUrl(url.origin, r.token ?? '')
			]
				.map(csvCell)
				.join(',')
		);
		return new Response(
			'\uFEFF' +
				['created_at,email,name,source,unsubscribed_at,unsubscribe_url', ...lines].join('\n'),
			{
				headers: {
					'Content-Type': 'text/csv; charset=utf-8',
					'Content-Disposition': 'attachment; filename="subscribers.csv"',
					'Cache-Control': 'no-store'
				}
			}
		);
	}

	const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
	const limit = Math.min(
		200,
		Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || 100))
	);
	const [rows, counts] = await Promise.all([
		listSubscribers(db, { limit, offset: (page - 1) * limit }),
		countSubscribers(db)
	]);
	const values = rows.map((r) => ({
		...r,
		email: revealed ? r.email : maskEmail(r.email),
		name: revealed ? r.name : r.name ? maskName(r.name) : null
	}));
	return json(
		{ values, page, ...counts, totalPages: Math.max(1, Math.ceil(counts.total / limit)) },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};
