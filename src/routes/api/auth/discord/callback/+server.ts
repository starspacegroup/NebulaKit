import { fetchWithTimeout } from '$lib/server/outbound';
import { redirectUnlessSignupAllowed } from '$lib/server/access-gate';
import { mayAddLogin } from '$lib/server/password-change';
import { reconcileOAuthAccount } from '$lib/server/oauth-account';
import { applyDiscordProfile } from '$lib/server/discord-profile';
import { finalizeOAuthLogin } from '$lib/server/oauth-finalization';
import { getAuthProviderCredentials } from '$lib/utils/auth-provider-config';
import {
	consumeOAuthTransaction,
	readOAuthStateCookie,
	verifyOAuthState,
	verifyOAuthTransaction
} from '$lib/utils/oauth-state';
import { discordDisplayName, discordEmailPolicy } from '$lib/utils/discord-identity';
import { findValidSession } from '$lib/utils/db';
import { trackSignIn } from '$lib/server/sign-ins';
import { isRedirect, redirect } from '@sveltejs/kit';
import { publicOrigin } from '$lib/utils/public-origin';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, platform, locals, request }) => {
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	if (!code) throw redirect(302, '/auth/login?error=no_code');

	const db = platform?.env?.DB;
	if (!db) {
		const browserState = await verifyOAuthState(
			'discord',
			state,
			readOAuthStateCookie('discord', cookies, url),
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
		'discord',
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
		const { clientId, clientSecret } = await getAuthProviderCredentials(platform, 'discord');
		if (!clientId || !clientSecret) {
			throw redirect(302, '/auth/login?error=not_configured');
		}

		const tokenResponse = await fetchWithTimeout('https://discord.com/api/oauth2/token', {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				client_id: clientId,
				client_secret: clientSecret,
				code,
				grant_type: 'authorization_code',
				redirect_uri: `${publicOrigin(url, request?.headers)}/api/auth/discord/callback`
			})
		});
		if (!tokenResponse.ok) throw redirect(302, '/auth/login?error=token_exchange_failed');

		const accessToken = (await tokenResponse.json()).access_token;
		if (!accessToken) throw redirect(302, '/auth/login?error=no_access_token');

		const transaction = await consumeOAuthTransaction(
			db,
			'discord',
			state,
			cookies,
			url,
			platform.env.SESSION_SECRET,
			currentSessionToken || undefined
		);
		if (!transaction) throw redirect(302, '/auth/login?error=invalid_state');

		const userResponse = await fetchWithTimeout('https://discord.com/api/users/@me', {
			headers: { Authorization: `Bearer ${accessToken}` }
		});
		if (!userResponse.ok) throw redirect(302, '/auth/login?error=user_fetch_failed');
		const discordUser = await userResponse.json();
		const providerUserId = `discord_${discordUser.id}`;
		const emailPolicy = discordEmailPolicy(discordUser);

		const { userId, linkedProvider, login } = await reconcileOAuthAccount({
			db,
			provider: 'discord',
			providerAccountId: discordUser.id,
			legacyUserId: providerUserId,
			// Discord returns unverified addresses too. Matching one to an existing
			// account would let anyone who registers a Discord account with a victim's
			// email take that account over, so only a verified address may match.
			email: emailPolicy.matchEmail,
			linkingUserId: transaction.intent === 'link' ? existingUser?.id : undefined,
			linkingSessionToken: currentSessionToken || undefined,
			createUser: async (id) => {
				// Discord cannot bootstrap ownership; privilege comes from a canonical linked account.
				await redirectUnlessSignupAllowed(platform, {
					email: emailPolicy.newAccountEmail,
					isOwner: false
				});
				await db
					.prepare(
						`INSERT INTO users (id, email, name, created_at)
						 VALUES (?, ?, ?, CURRENT_TIMESTAMP)`
					)
					.bind(id, emailPolicy.newAccountEmail, discordDisplayName(discordUser))
					.run();
			},
			updateUser: async (id, match) => {
				if (match !== 'legacy') return;
				await db
					.prepare('UPDATE users SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
					.bind(discordDisplayName(discordUser), id)
					.run();
			}
		});

		await applyDiscordProfile(db, userId, discordUser);

		return finalizeOAuthLogin({
			db,
			platform,
			url,
			request,
			method: 'discord',
			userId,
			currentSessionToken: linkedProvider ? currentSessionToken || undefined : undefined,
			linkedProvider,
			login
		});
	} catch (error) {
		if (isRedirect(error)) throw error;
		console.error('Discord OAuth callback error:', error);
		await trackSignIn(platform, request, {
			method: 'discord',
			success: false,
			reason: 'provider error'
		});
		throw redirect(302, '/auth/login?error=oauth_failed');
	}
};
