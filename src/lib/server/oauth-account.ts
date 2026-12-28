import { claimByEmail, idOpens, markEmailConfirmed, requireSession } from '$lib/server/email-claim';
import { mergeAccounts } from '$lib/services/account-merge';
import { findUserByEmailOrAlias } from '$lib/utils/auth-identity';
import { hashSessionToken } from '$lib/utils/db';
import type { OAuthProvider } from '$lib/utils/oauth-state';
import type { D1Database } from '@cloudflare/workers-types';

interface ReconcileOAuthAccountOptions {
	db: D1Database;
	provider: OAuthProvider;
	providerAccountId: string;
	legacyUserId: string;
	/** Only an address the provider has confirmed. Pass nothing otherwise. */
	email?: string | null;
	linkingUserId?: string;
	/** With linkingUserId: the session doing the linking. It must still exist at the write. */
	linkingSessionToken?: string;
	createUser(userId: string): Promise<void>;
	updateUser(userId: string, match: 'link' | 'email' | 'legacy'): Promise<void>;
}

interface ReconciledOAuthAccount {
	userId: string;
	linkedProvider?: OAuthProvider;
	/** Set when the provider login must still be good after the session is made (shutOut). */
	login?: { provider: OAuthProvider; providerAccountId: string };
}

async function findLinkedUserId(
	db: D1Database,
	provider: OAuthProvider,
	providerAccountId: string
): Promise<string | null> {
	const account = await db
		.prepare('SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_account_id = ?')
		.bind(provider, providerAccountId)
		.first<{ user_id: string }>();
	return account?.user_id ?? null;
}

async function ensureOAuthAccount(
	db: D1Database,
	userId: string,
	provider: OAuthProvider,
	providerAccountId: string,
	/** SQL that must still find a row, so a claim in between stops the link. */
	while_?: { exists: string; values: string[] }
): Promise<void> {
	const existing = await db
		.prepare('SELECT id FROM oauth_accounts WHERE user_id = ? AND provider = ?')
		.bind(userId, provider)
		.first<{ id: string }>();
	if (existing) return;

	await db
		.prepare(
			while_
				? `INSERT INTO oauth_accounts (id, user_id, provider, provider_account_id, created_at)
				   SELECT ?, ?, ?, ?, CURRENT_TIMESTAMP WHERE EXISTS (${while_.exists})`
				: `INSERT INTO oauth_accounts (id, user_id, provider, provider_account_id, created_at)
				   VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`
		)
		.bind(crypto.randomUUID(), userId, provider, providerAccountId, ...(while_?.values ?? []))
		.run();
}

export async function reconcileOAuthAccount(
	options: ReconcileOAuthAccountOptions
): Promise<ReconciledOAuthAccount> {
	const result = await reconcile(options);
	await markEmailConfirmed(options.db, result.userId, options.email);
	return result;
}

async function reconcile({
	db,
	provider,
	providerAccountId,
	legacyUserId,
	email,
	linkingUserId,
	linkingSessionToken,
	createUser,
	updateUser
}: ReconcileOAuthAccountOptions): Promise<ReconciledOAuthAccount> {
	const login = { provider, providerAccountId };
	const linkedUserId = await findLinkedUserId(db, provider, providerAccountId);

	if (linkingUserId) {
		const sessionId = linkingSessionToken && (await hashSessionToken(linkingSessionToken));
		let stored = linkedUserId !== null;
		if (linkedUserId && linkedUserId !== linkingUserId) {
			await mergeAccounts(
				db,
				linkedUserId,
				linkingUserId,
				sessionId ? [requireSession(db, linkingUserId, sessionId)] : []
			);
		} else if (!linkedUserId) {
			await ensureOAuthAccount(
				db,
				linkingUserId,
				provider,
				providerAccountId,
				sessionId
					? {
							exists: 'SELECT 1 FROM sessions WHERE id = ? AND user_id = ?',
							values: [sessionId, linkingUserId]
						}
					: undefined
			);
			stored = true;
		}
		await updateUser(linkingUserId, 'link');
		return { userId: linkingUserId, linkedProvider: provider, ...(stored && { login }) };
	}

	if (linkedUserId) {
		const linkedUser = await db
			.prepare('SELECT id FROM users WHERE id = ?')
			.bind(linkedUserId)
			.first<{ id: string }>();
		if (linkedUser) return { userId: linkedUser.id, login };
	}

	const [emailUser, idUser] = await Promise.all([
		findUserByEmailOrAlias(db, email),
		db
			.prepare('SELECT id, email_verified_at FROM users WHERE id = ?')
			.bind(legacyUserId)
			.first<{ id: string; email_verified_at?: string | null }>()
	]);
	const legacyUser = idUser && idOpens(Boolean(idUser.email_verified_at)) ? idUser : null;
	// Before anything is merged in, so only what was on the account already is removed.
	const matchedUser =
		emailUser && (await claimByEmail(db, emailUser.id, email!)) ? emailUser : null;

	if (matchedUser) {
		if (legacyUser && legacyUser.id !== matchedUser.id) {
			await mergeAccounts(db, legacyUser.id, matchedUser.id);
		}
		await ensureOAuthAccount(db, matchedUser.id, provider, providerAccountId);
		await updateUser(matchedUser.id, 'email');
		return { userId: matchedUser.id };
	}

	if (legacyUser) {
		await ensureOAuthAccount(db, legacyUser.id, provider, providerAccountId, {
			exists: 'SELECT 1 FROM users WHERE id = ? AND email_verified_at IS NULL',
			values: [legacyUser.id]
		});
		await updateUser(legacyUser.id, 'legacy');
		return { userId: legacyUser.id, login };
	}

	// The id belongs to an account this sign-in may not open: make another.
	const userId = idUser ? crypto.randomUUID() : legacyUserId;
	await createUser(userId);
	await ensureOAuthAccount(db, userId, provider, providerAccountId);
	return { userId };
}
