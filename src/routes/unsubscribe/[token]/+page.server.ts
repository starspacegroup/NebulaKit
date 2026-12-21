/**
 * /unsubscribe/<token> - leave the email list.
 *
 * Opening the link only asks; the button does it. Mail scanners and link previews fetch links on
 * their own, and a GET that unsubscribed would take people off the list who never chose to leave.
 */
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { maskEmail } from '$lib/server/pii-mask';
import { byToken, unsubscribe } from '$lib/server/subscribers';

export const load: PageServerLoad = async ({ params, platform, setHeaders }) => {
	setHeaders({
		'Cache-Control': 'private, no-store',
		'X-Robots-Tag': 'noindex, nofollow',
		'Referrer-Policy': 'no-referrer'
	});
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The list is not available just now.');
	const s = await byToken(db, params.token);
	if (!s) throw error(404, 'This unsubscribe link is not on our list.');
	// Masked: the link may be forwarded, and the page need not show the address.
	return { email: maskEmail(s.email), left: Boolean(s.unsubscribedAt) };
};

export const actions: Actions = {
	default: async ({ params, platform }) => {
		const db = platform?.env?.DB;
		if (!db) return fail(503, { error: 'The list is not available just now.' });
		if (!(await unsubscribe(db, params.token)))
			return fail(404, { error: 'This unsubscribe link is not on our list.' });
		return { done: true };
	}
};
