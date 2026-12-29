/**
 * Public: put an email address on the list (the NewsletterSignup form).
 *
 * Opt-in: 404 until the owner turns subscribers on at /admin/subscribers. The answer is the
 * same whether the address was new or already there, so the form cannot be used to find out who is
 * on the list. A filled-in `website` field is the honeypot: people never see it, bots fill it, and
 * they get the same answer with nothing stored. Rate limited per client address; the owner is
 * emailed once per new address.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clientAddress } from '$lib/server/login-throttle';
import { SUBSCRIBE_LIMITS, hitLimits } from '$lib/server/request-limit';
import { sendSubscriberNotice } from '$lib/server/subscriber-emails';
import { subscribe, subscribersEnabled, validateSignup } from '$lib/server/subscribers';

export const POST: RequestHandler = async ({ request, platform }) => {
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The list is not available just now.');
	if (!(await subscribersEnabled(db))) throw error(404, 'Not found');
	const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
	if (typeof body.website === 'string' && body.website.trim()) return json({ ok: true });
	const limit = await hitLimits(db, SUBSCRIBE_LIMITS, clientAddress(request));
	if (!limit.allowed) {
		return json(
			{ message: 'Too many signups from this connection. Please try again later.' },
			{ status: 429, headers: { 'Retry-After': String(limit.retryAfter) } }
		);
	}
	const checked = validateSignup(body);
	if (!checked.ok) throw error(400, checked.error);
	const { added } = await subscribe(db, checked.value);
	if (added) await sendSubscriberNotice(platform, checked.value);
	return json({ ok: true });
};
