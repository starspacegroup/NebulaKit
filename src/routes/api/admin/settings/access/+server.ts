import { error, json } from '@sveltejs/kit';
import { requireAdmin, requireOwner } from '$lib/server/auth-guards';
import { loadAccessConfig, saveAccessConfig } from '$lib/server/access-gate';
import type { RequestHandler } from './$types';

/**
 * Who may create an account and who may sign in (docs/ACCESS_GATE.md). Open by
 * default. Read by any admin; changed by the owner only. Audited via AUDIT_RULES
 * (the allowlist itself is never copied into the audit row).
 */
export const GET: RequestHandler = async ({ locals, platform }) => {
	requireAdmin(locals);
	return json(await loadAccessConfig(platform));
};

export const PUT: RequestHandler = async ({ locals, platform, request }) => {
	requireOwner(locals);
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'Database not available');
	let body: { allowSignups?: unknown; loginAllowlist?: unknown } | null;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'Expected a JSON body');
	}
	if (typeof body?.allowSignups !== 'boolean')
		throw error(400, 'allowSignups must be true or false');
	if (body.loginAllowlist !== undefined && typeof body.loginAllowlist !== 'string')
		throw error(400, 'loginAllowlist must be text');
	if (platform?.env?.ALLOW_SIGNUPS !== undefined || platform?.env?.LOGIN_ALLOWLIST !== undefined)
		throw error(409, 'The policy is pinned by an environment variable; change it there.');
	const saved = await saveAccessConfig(db, {
		allowSignups: body.allowSignups,
		loginAllowlist: (body.loginAllowlist as string | undefined) ?? ''
	});
	return json({ success: true, ...saved });
};
