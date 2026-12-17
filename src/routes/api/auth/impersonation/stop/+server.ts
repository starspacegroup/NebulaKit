import { recordAudit } from '$lib/server/audit';
import { restoreActorSession } from '$lib/server/impersonation';
import { buildSessionCookieHeader } from '$lib/utils/session';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * End an impersonation. The real actor comes ONLY from server state: the id the
 * auth hook read out of `sessions.data` and re-validated this request. The actor's
 * session is rebuilt from their CURRENT row, never from a stored snapshot, and the
 * impersonation row is deleted so its cookie cannot be replayed. POST + JSON only.
 */
export const POST: RequestHandler = async ({ locals, platform, request, cookies, url }) => {
	const impersonator = locals.user?.impersonator;
	if (!locals.user || !impersonator) throw error(400, 'Not impersonating anyone');
	if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
		throw error(415, 'Send application/json');
	}
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'Database not available');

	const token = await restoreActorSession(db, platform, impersonator.id, cookies.get('session'));
	await recordAudit(db, {
		actorId: impersonator.id,
		actorLogin: impersonator.login,
		action: 'user.impersonate_stop',
		targetType: 'user',
		targetId: locals.user.id,
		summary: 'Stopped signing in as a user'
	});
	if (!token) {
		cookies.delete('session', { path: '/' });
		return json({ success: true, redirectTo: '/auth/login' });
	}
	return json(
		{ success: true, redirectTo: '/admin/users' },
		{ headers: { 'Set-Cookie': buildSessionCookieHeader(token, url), 'Cache-Control': 'no-store' } }
	);
};
