import { mayAddLogin } from '$lib/server/password-change';
import { error, redirect } from '@sveltejs/kit';
import { getAuthProviderCredentials } from '$lib/utils/auth-provider-config';
import {
	createOAuthTransaction,
	oauthStateCookieName,
	oauthStateCookieOptions
} from '$lib/utils/oauth-state';
import { findValidSession } from '$lib/utils/db';
import { publicOrigin } from '$lib/utils/public-origin';
import type { RequestHandler } from './$types';

/**
 * Begin Google sign-in (opt-in: needs a client id and secret from the Auth Keys admin or
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). Uses the same server-stored, one-time, session-bound
 * OAuth transaction as GitHub and Discord (src/lib/utils/oauth-state.ts).
 */
export const GET: RequestHandler = async ({ platform, url, cookies, locals, request }) => {
	const { clientId, clientSecret } = await getAuthProviderCredentials(platform, 'google');
	if (!clientId || !clientSecret) throw redirect(302, '/setup?error=oauth_not_configured');

	const linking = url.searchParams.get('mode') === 'link';
	if (linking && !locals.user) throw redirect(302, '/auth/login?error=authentication_required');
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'OAuth state storage is unavailable');
	const rawSessionToken = linking ? cookies.get('session') : undefined;
	const boundSessionToken =
		rawSessionToken && (await findValidSession(db, rawSessionToken)) ? rawSessionToken : undefined;
	if (linking && !boundSessionToken) {
		throw redirect(302, '/auth/login?error=authentication_required');
	}
	if (linking && !(await mayAddLogin(db, boundSessionToken))) {
		throw redirect(302, '/profile?error=sign_in_again');
	}
	const { state, cookie } = await createOAuthTransaction(
		db,
		'google',
		linking ? 'link' : 'login',
		linking ? locals.user?.id : undefined,
		boundSessionToken || undefined,
		platform?.env?.SESSION_SECRET
	);
	cookies.set(oauthStateCookieName('google', url), cookie, oauthStateCookieOptions('google', url));

	const params = new URLSearchParams({
		client_id: clientId,
		redirect_uri: `${publicOrigin(url, request?.headers)}/api/auth/google/callback`,
		response_type: 'code',
		scope: 'openid email profile',
		state,
		// A returning user picks the account; nothing is granted without that click.
		prompt: 'select_account'
	});
	throw redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params}`);
};
