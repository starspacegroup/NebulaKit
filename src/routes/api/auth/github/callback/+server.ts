import { fetchWithTimeout } from '$lib/server/outbound';
import { redirectUnlessSignupAllowed } from '$lib/server/access-gate';
import { mayAddLogin } from '$lib/server/password-change';
import { confirmedGitHubEmail } from '$lib/utils/github-identity';
import { reconcileOAuthAccount } from '$lib/server/oauth-account';
import { finalizeOAuthLogin } from '$lib/server/oauth-finalization';
import { resolveOwnerStatus } from '$lib/utils/auth-identity';
import { getAuthProviderCredentials } from '$lib/utils/auth-provider-config';
import {
	consumeOAuthTransaction,
	readOAuthStateCookie,
	verifyOAuthState,
	verifyOAuthTransaction
} from '$lib/utils/oauth-state';
import { findValidSession } from '$lib/utils/db';
import { trackSignIn } from '$lib/server/sign-ins';
import { isRedirect, redirect } from '@sveltejs/kit';
import { publicOrigin } from '$lib/utils/public-origin';
import type { RequestHandler } from './$types';
import { site } from '$lib/site.config';

export const GET: RequestHandler = async ({ url, cookies, platform, locals, request }) => {
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	if (!code) throw redirect(302, '/auth/login?error=no_code');

	const db = platform?.env?.DB;
	if (!db) {
		const browserState = await verifyOAuthState(
			'github',
			state,
			readOAuthStateCookie('github', cookies, url),
			platform?.env?.SESSION_SECRET
		);
		throw redirect(
			302,
			browserState ? '/auth/login?error=oauth_failed' : '/auth/login?error=invalid_state'
		);
	}

	// The session cookie is an opaque token under the merged scheme; validate it
	// against the sessions table before treating the caller as logged in — a
	// stale or forged cookie must not count as a live session for the link flow.
	const rawSessionToken = cookies.get('session');
	const currentSessionToken =
		rawSessionToken && (await findValidSession(db, rawSessionToken)) ? rawSessionToken : null;
	const pendingTransaction = await verifyOAuthTransaction(
		db,
		'github',
		state,
		cookies,
		url,
		platform.env.SESSION_SECRET,
		currentSessionToken || undefined
	);
	if (!pendingTransaction) throw redirect(302, '/auth/login?error=invalid_state');

	const existingUser = pendingTransaction.intent === 'link' ? locals.user : null;
	if (pendingTransaction.intent === 'link' && existingUser?.id !== pendingTransaction.userId) {
		throw redirect(302, '/auth/login?error=invalid_state');
	}
	// Checked again here: the recent sign-in may have run out while at the provider.
	if (
		pendingTransaction.intent === 'link' &&
		!(await mayAddLogin(db, currentSessionToken || undefined))
	) {
		throw redirect(302, '/profile?error=sign_in_again');
	}

	try {
		const { clientId, clientSecret } = await getAuthProviderCredentials(platform, 'github');
		if (!clientId || !clientSecret) {
			throw redirect(302, '/auth/login?error=not_configured');
		}

		const tokenResponse = await fetchWithTimeout('https://github.com/login/oauth/access_token', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({
				client_id: clientId,
				client_secret: clientSecret,
				code,
				redirect_uri: `${publicOrigin(url, request?.headers)}/api/auth/github/callback`
			})
		});
		if (!tokenResponse.ok) throw redirect(302, '/auth/login?error=token_exchange_failed');

		const accessToken = (await tokenResponse.json()).access_token;
		if (!accessToken) throw redirect(302, '/auth/login?error=no_access_token');

		// Consume state after authenticating the provider response and before identity mutations.
		const transaction = await consumeOAuthTransaction(
			db,
			'github',
			state,
			cookies,
			url,
			platform.env.SESSION_SECRET,
			currentSessionToken || undefined
		);
		if (!transaction) throw redirect(302, '/auth/login?error=invalid_state');

		const userResponse = await fetchWithTimeout('https://api.github.com/user', {
			headers: {
				Authorization: `Bearer ${accessToken}`,
				Accept: 'application/vnd.github.v3+json',
				'User-Agent': site.name
			}
		});
		if (!userResponse.ok) throw redirect(302, '/auth/login?error=user_fetch_failed');
		const githubUser = await userResponse.json();
		const providerAccountId = githubUser.id.toString();
		// The profile does not say the address is confirmed; the address list does.
		let confirmedEmail: string | null = null;
		if (githubUser.email) {
			const emailsResponse = await fetchWithTimeout('https://api.github.com/user/emails', {
				headers: {
					Authorization: `Bearer ${accessToken}`,
					Accept: 'application/vnd.github.v3+json',
					'User-Agent': site.name
				}
			});
			if (!emailsResponse.ok) throw redirect(302, '/auth/login?error=user_fetch_failed');
			confirmedEmail = confirmedGitHubEmail(githubUser.email, await emailsResponse.json());
		}

		const { userId, linkedProvider, login } = await reconcileOAuthAccount({
			db,
			provider: 'github',
			providerAccountId,
			legacyUserId: providerAccountId,
			email: confirmedEmail,
			linkingUserId: transaction.intent === 'link' ? existingUser?.id : undefined,
			linkingSessionToken: currentSessionToken || undefined,
			createUser: async (id) => {
				const isOwner = await resolveOwnerStatus(platform, {
					id,
					github_login: githubUser.login
				});
				await redirectUnlessSignupAllowed(platform, {
					email: githubUser.email || `${githubUser.login}@github.local`,
					isOwner
				});
				await db
					.prepare(
						`INSERT INTO users (id, email, name, github_login, github_avatar_url, is_admin, created_at)
						 VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
					)
					.bind(
						id,
						confirmedEmail || `${githubUser.login}@github.local`,
						githubUser.name,
						githubUser.login,
						githubUser.avatar_url,
						isOwner ? 1 : 0
					)
					.run();
			},
			updateUser: async (id, match) => {
				if (match === 'legacy') {
					await db
						.prepare(
							`UPDATE users SET name = ?, github_login = ?, github_avatar_url = ?,
							 updated_at = CURRENT_TIMESTAMP WHERE id = ?`
						)
						.bind(githubUser.name, githubUser.login, githubUser.avatar_url, id)
						.run();
					return;
				}
				await db
					.prepare(
						'UPDATE users SET github_login = ?, github_avatar_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
					)
					.bind(githubUser.login, githubUser.avatar_url, id)
					.run();
			}
		});

		return finalizeOAuthLogin({
			db,
			platform,
			url,
			request,
			method: 'github',
			userId,
			currentSessionToken: linkedProvider ? currentSessionToken || undefined : undefined,
			linkedProvider,
			login
		});
	} catch (error) {
		if (isRedirect(error)) throw error;
		console.error('GitHub OAuth callback error:', error);
		await trackSignIn(platform, request, {
			method: 'github',
			success: false,
			reason: 'provider error'
		});
		throw redirect(302, '/auth/login?error=oauth_failed');
	}
};
