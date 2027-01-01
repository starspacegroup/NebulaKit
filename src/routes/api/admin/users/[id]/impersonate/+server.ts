import { actorRole, loadTarget, rankOf } from '$lib/server/admin-target';
import { canImpersonate } from '$lib/access/impersonation';
import { requireAdmin } from '$lib/server/auth-guards';
import { recordAudit } from '$lib/server/audit';
import { openImpersonationSession } from '$lib/server/impersonation';
import { resolveOwnerStatus } from '$lib/utils/auth-identity';
import { buildSessionCookieHeader, createSessionUser } from '$lib/utils/session';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Start signing in as another user (docs/IMPERSONATION.md). The decision is the
 * pure rule in `$lib/access/impersonation`, applied to the STORED target row and
 * the actor's session (which the auth hook re-read from D1 this request). JSON
 * only: a cross-site form cannot send it, which is the CSRF guard. The audit row
 * is written here, with the real actor, whether or not it is allowed.
 */
export const POST: RequestHandler = async ({ locals, params, platform, request, cookies, url }) => {
	const actor = requireAdmin(locals);
	if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
		throw error(415, 'Send application/json');
	}
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'Database not available');

	const target = await loadTarget(db, params.id);
	const targetRole = await rankOf(platform, target);
	const decision = canImpersonate(
		{
			id: actor.id,
			role: actor.role,
			isOwner: actor.isOwner,
			isAdmin: actor.isAdmin,
			isSuperAdmin: actor.isSuperAdmin,
			permissions: actor.permissions,
			impersonating: Boolean(actor.impersonator)
		},
		{ id: target.id, role: targetRole }
	);
	const audit = {
		actorId: actor.id,
		actorLogin: actor.login,
		targetType: 'user',
		targetId: target.id
	};
	if (!decision.ok) {
		await recordAudit(db, {
			...audit,
			action: 'user.impersonate_denied',
			summary: 'Impersonation was refused',
			detail: { reason: decision.reason, actorRole: actorRole(actor) }
		});
		throw error(403, decision.reason ?? 'Not allowed');
	}

	const isOwner = await resolveOwnerStatus(platform, target);
	const sessionUser = createSessionUser({
		...target,
		github_avatar_url: null,
		isOwner,
		isAdmin: targetRole !== 'user'
	});
	const token = await openImpersonationSession(db, sessionUser, actor.id, cookies.get('session'));
	if (!token) throw error(401, 'Your session ended. Sign in again.');
	await recordAudit(db, {
		...audit,
		action: 'user.impersonate_start',
		summary: 'Started signing in as a user'
	});
	return json(
		{ success: true, redirectTo: '/' },
		{ headers: { 'Set-Cookie': buildSessionCookieHeader(token, url), 'Cache-Control': 'no-store' } }
	);
};
