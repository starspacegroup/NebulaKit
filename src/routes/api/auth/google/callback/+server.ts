import { fetchWithTimeout } from '$lib/server/outbound';
import { mayAddLogin } from '$lib/server/password-change';
import { redirectUnlessSignupAllowed } from '$lib/server/access-gate';
import { reconcileOAuthAccount } from '$lib/server/oauth-account';
import { finalizeOAuthLogin } from '$lib/server/oauth-finalization';
import { getAuthProviderCredentials } from '$lib/utils/auth-provider-config';
import {
	consumeOAuthTransaction,
	readOAuthStateCookie,
	verifyOAuthState,
	verifyOAuthTransaction
} from '$lib/utils/oauth-state';
import {
	googleAvatarUrl,
	googleDisplayName,
	googleEmailPolicy,
	googleSubject
} from '$lib/utils/google-identity';
import { findValidSession } from '$lib/utils/db';
import { trackSignIn } from '$lib/server/sign-ins';
import { isRedirect, redirect } from '@sveltejs/kit';
import { publicOrigin } from '$lib/utils/public-origin';
import type { RequestHandler } from './$types';

/**
 * Google sign-in callback. Same order of checks as the GitHub and Discord callbacks: the state is
 * verified against the stored one-time transaction BEFORE the code is exchanged, and consumed
 * atomically AFTER the provider has answered and BEFORE any identity is touched, so a replayed or
 * forged callback changes nothing. No cookie CSRF shortcut is used.
 */
export const GET: RequestHandler = async ({ url, cookies, platform, locals, request }) => {
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	if (!code) throw redirect(302, '/auth/login?error=no_code');

	const db = platform?.env?.DB;
	if (!db) {
		const browserState = await verifyOAuthState(
			'google',
			state,
			readOAuthStateCookie('google', cookies, url),
			platform?.env?.SESSION_SECRET
		);
		throw redirect(
			302,
			browserState ? '/auth/login?error=oauth_failed' : '/auth/login?error=invalid_state'
		);
	}

	const rawSessionToken = cookies.get('session');
	const currentSessionToken =
		rawSessionToken && (await findValidSession(db, rawSessionToken)) ? rawSessionToken : null;
	const pending = await verifyOAuthTransaction(
		db,
		'google',
		state,
		cookies,
		url,
		platform.env.SESSION_SECRET,
		currentSessionToken || undefined
	);
	if (!pending) throw redirect(302, '/auth/login?error=invalid_state');

	const existingUser = pending.intent === 'link' ? locals.user : null;
	if (pending.intent === 'link' && existingUser?.id !== pending.userId) {
		throw redirect(302, '/auth/login?error=invalid_state');
	}
	// Checked again here: the recent sign-in may have run out while at the provider.
	if (pending.intent === 'link' && !(await mayAddLogin(db, currentSessionToken || undefined))) {
		throw redirect(302, '/profile?error=sign_in_again');
	}

	try {
		const { clientId, clientSecret } = await getAuthProviderCredentials(platform, 'google');
		if (!clientId || !clientSecret) throw redirect(302, '/auth/login?error=not_configured');

		const tokenResponse = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				client_id: clientId,
				client_secret: clientSecret,
				code,
				grant_type: 'authorization_code',
				redirect_uri: `${publicOrigin(url, request?.headers)}/api/auth/google/callback`
			})
		});
		if (!tokenResponse.ok) throw redirect(302, '/auth/login?error=token_exchange_failed');
		const accessToken = (await tokenResponse.json()).access_token;
		if (!accessToken) throw redirect(302, '/auth/login?error=no_access_token');

		const transaction = await consumeOAuthTransaction(
			db,
			'google',
			state,
			cookies,
			url,
			platform.env.SESSION_SECRET,
			currentSessionToken || undefined
		);
		if (!transaction) throw redirect(302, '/auth/login?error=invalid_state');

		const userResponse = await fetchWithTimeout(
			'https://openidconnect.googleapis.com/v1/userinfo',
			{
				headers: { Authorization: `Bearer ${accessToken}` }
			}
		);
		if (!userResponse.ok) throw redirect(302, '/auth/login?error=user_fetch_failed');
		const googleUser = await userResponse.json();
		const sub = googleSubject(googleUser);
		if (!sub) throw redirect(302, '/auth/login?error=user_fetch_failed');
		const emailPolicy = googleEmailPolicy(googleUser);
		const avatar = googleAvatarUrl(googleUser);

		const { userId, linkedProvider, login } = await reconcileOAuthAccount({
			db,
			provider: 'google',
			providerAccountId: sub,
			legacyUserId: `google_${sub}`,
			// Only an address Google verified may match an existing account.
			email: emailPolicy.matchEmail,
			linkingUserId: transaction.intent === 'link' ? existingUser?.id : undefined,
			linkingSessionToken: currentSessionToken || undefined,
			createUser: async (id) => {
				// Google cannot bootstrap ownership; privilege comes from a canonical linked account.
				await redirectUnlessSignupAllowed(platform, {
					email: emailPolicy.newAccountEmail,
					isOwner: false
				});
				await db
					.prepare(
						`INSERT INTO users (id, email, name, github_avatar_url, created_at)
						 VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`
					)
					.bind(id, emailPolicy.newAccountEmail, googleDisplayName(googleUser), avatar)
					.run();
			},
			updateUser: async (id, match) => {
				if (match !== 'legacy') return;
				await db
					.prepare('UPDATE users SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
					.bind(googleDisplayName(googleUser), id)
					.run();
			}
		});

		return finalizeOAuthLogin({
			db,
			platform,
			url,
			request,
			method: 'google',
			userId,
			currentSessionToken: linkedProvider ? currentSessionToken || undefined : undefined,
			linkedProvider,
			login
		});
	} catch (error) {
		if (isRedirect(error)) throw error;
		console.error('Google OAuth callback error:', error);
		await trackSignIn(platform, request, {
			method: 'google',
			success: false,
			reason: 'provider error'
		});
		throw redirect(302, '/auth/login?error=oauth_failed');
	}
};
