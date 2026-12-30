import { shutOut } from '$lib/server/email-claim';
import {
	createAuthSession,
	deleteSession,
	getAuthSession,
	replaceAuthSession
} from '$lib/utils/db';
import { resolveOwnerStatus, type AuthIdentityRecord } from '$lib/utils/auth-identity';
import { buildSessionCookieHeader, createSessionUser, justSignedIn } from '$lib/utils/session';
import { publicOrigin } from '$lib/utils/public-origin';
import type { D1Database } from '@cloudflare/workers-types';
import type { OAuthProvider } from '$lib/utils/oauth-state';
import { redirectUnlessSignInAllowed } from '$lib/server/access-gate';
import { trackSignIn } from '$lib/server/sign-ins';

interface FinalizeOAuthLoginOptions {
	db: D1Database;
	platform: App.Platform;
	url: URL;
	/** The callback request, for opt-in sign-in tracking only. */
	request?: Request;
	/** Which provider signed the person in, for opt-in sign-in tracking only. */
	method?: 'github' | 'discord' | 'google';
	userId: string;
	currentSessionToken?: string;
	linkedProvider?: OAuthProvider;
	/** The provider login to check once the session exists; see shutOut. */
	login?: { provider: OAuthProvider; providerAccountId: string };
}

/**
 * Merge resolution record: this finalization used to mint main's HMAC-signed
 * DB session. It now issues the opaque-sessions scheme instead — the cookie
 * carries an opaque token, the trusted payload lives in sessions.data, and a
 * link-flow re-auth revokes the previous token in the same D1 batch
 * (replaceAuthSession), preserving main's no-replay property.
 */
export async function finalizeOAuthLogin({
	db,
	platform,
	url,
	request,
	method,
	userId,
	currentSessionToken,
	linkedProvider,
	login
}: FinalizeOAuthLoginOptions): Promise<Response> {
	const user = await db
		.prepare(
			'SELECT id, email, name, github_login, github_avatar_url, is_admin FROM users WHERE id = ?'
		)
		.bind(userId)
		.first<AuthIdentityRecord>();
	if (!user) throw new Error('OAuth user disappeared before session finalization');

	try {
		await db
			.prepare('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?')
			.bind(userId)
			.run();
	} catch {
		// Never stop someone signing in over the "last sign-in" note.
	}

	const isOwner = await resolveOwnerStatus(platform, user);
	// Linking a provider to a live session opens no new session, so it is not gated.
	if (!linkedProvider) await redirectUnlessSignInAllowed(platform, { email: user.email, isOwner });
	const sessionUser = createSessionUser({
		...user,
		isOwner,
		isAdmin: user.is_admin === 1 || isOwner
	});
	// Linking a provider is not a sign-in: the new session keeps the old sign-in time.
	const payload = linkedProvider
		? {
				...sessionUser,
				signedInAt: currentSessionToken
					? (await getAuthSession(db, currentSessionToken))?.signedInAt
					: undefined
			}
		: justSignedIn(sessionUser);
	const sessionToken = currentSessionToken
		? await replaceAuthSession(db, payload, currentSessionToken, 7)
		: await createAuthSession(db, payload, 7);
	const refused = () =>
		new Response(null, {
			status: 302,
			headers: { Location: new URL('/auth/login?error=oauth_failed', url.origin).toString() }
		});
	// The session being replaced was ended while we were with the provider.
	if (!sessionToken) return refused();
	// After the session exists, so a claim from here on ends it like any other.
	if (login && (await shutOut(db, userId, login.provider, login.providerAccountId))) {
		await deleteSession(db, sessionToken);
		return refused();
	}
	if (method && !linkedProvider)
		await trackSignIn(platform, request, { method, success: true, userId });
	if (isOwner && platform.env.KV) {
		const marker = await platform.env.KV.get('admin_first_login_completed');
		if (!marker) await platform.env.KV.put('admin_first_login_completed', 'true');
	}

	const destination = linkedProvider
		? `/profile?linked=${linkedProvider}`
		: isOwner || user.is_admin === 1
			? '/admin'
			: '/';

	return new Response(null, {
		status: 302,
		headers: {
			Location: new URL(destination, publicOrigin(url, request?.headers)).toString(),
			'Set-Cookie': buildSessionCookieHeader(sessionToken, url)
		}
	});
}
