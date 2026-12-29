import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requirePermission } from '$lib/server/auth-guards';
import { clientAddress } from '$lib/server/login-throttle';
import { EARLY_ACCESS_LIMITS, hitLimits } from '$lib/server/request-limit';
import {
	addEmailSignup,
	countEarlyAccessSignups,
	listEarlyAccessSignups
} from '$lib/services/early-access';
import { csvCell, validateEmail } from '$lib/utils/early-access-validation';
import { isPiiRevealed, maskEmail, PII_REVEAL_COOKIE } from '$lib/server/pii-mask';

/**
 * Public: join the early-access list with an email (docs/EARLY_ACCESS.md).
 * Idempotent: a repeat address reports `already`. Bots that fill the hidden
 * `company` honeypot get a pretend success and nothing is stored. No session
 * is created. Reachable behind the coming-soon gate (`/api/early-access` is on
 * its allowlist).
 */
export const POST: RequestHandler = async ({ request, platform }) => {
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');

	const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

	if (typeof body.company === 'string' && body.company.trim() !== '') {
		return json({ ok: true, already: false });
	}

	if (!(await hitLimits(db, EARLY_ACCESS_LIMITS, clientAddress(request))).allowed) {
		throw error(429, 'Too many sign-ups from this address. Try again later.');
	}

	const result = validateEmail(body.email);
	if (!result.ok) throw error(400, result.error);

	const { created } = await addEmailSignup(db, result.value, {
		referer: request.headers.get('referer'),
		userAgent: request.headers.get('user-agent')
	});
	return json({ ok: true, already: !created });
};

/**
 * Admin: the collected list. Addresses are masked unless the signed-in user may
 * reveal PII AND has reveal switched on. `?format=csv` follows the same rule:
 * it is a file of raw addresses, so it is refused (403) while the list would
 * be masked. A file never carries more than the screen does.
 */
export const GET: RequestHandler = async ({ locals, platform, url, cookies }) => {
	const user = requirePermission(locals, 'contact');
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');

	const revealed = isPiiRevealed(user, cookies.get(PII_REVEAL_COOKIE));

	if (url.searchParams.get('format') === 'csv') {
		if (!revealed) throw error(403, 'Turn on PII reveal (owner only) to export addresses.');
		const rows = await listEarlyAccessSignups(db, { limit: 10000, offset: 0 });
		const lines = rows.map((r) => [r.createdAt, r.email].map(csvCell).join(','));
		return new Response('\uFEFF' + ['created_at,email', ...lines].join('\n'), {
			headers: {
				'Content-Type': 'text/csv; charset=utf-8',
				'Content-Disposition': 'attachment; filename="early-access.csv"',
				'Cache-Control': 'no-store'
			}
		});
	}

	const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
	const limit = Math.min(
		200,
		Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || 100))
	);
	const [rows, total] = await Promise.all([
		listEarlyAccessSignups(db, { limit, offset: (page - 1) * limit }),
		countEarlyAccessSignups(db)
	]);
	const values = rows.map((r) => ({ ...r, email: revealed ? r.email : maskEmail(r.email) }));
	return json(
		{ values, page, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};
