/**
 * What happens when a provider confirms an email address that matches an account the provider is not
 * linked to yet. Whoever typed that address into the account may not own it, so an account whose
 * address was never confirmed loses every earlier way in before the owner of the address joins it.
 * The rule is proved in dafny/AccountGuard.dfy.
 */
import type { D1Database } from '@cloudflare/workers-types';
import BigNumber from 'bignumber.js';
import { AccountGuardCore } from './generated/account-guard-core.js';

const core = AccountGuardCore.__default;

export type EmailJoin = 'join' | 'clear-and-join' | 'refuse';

const RESULTS: EmailJoin[] = ['join', 'clear-and-join', 'refuse'];

export function emailJoin(primary: boolean, confirmed: boolean): EmailJoin {
	const result: BigNumber = core.EmailJoin(primary, confirmed);
	return RESULTS[result.toNumber()];
}

/** Whether an account may still be found by its own id, with no stored provider link. */
export function idOpens(confirmed: boolean): boolean {
	return core.IdOpens(confirmed);
}

/**
 * Settle a match on `email`, which the provider has confirmed. Returns false when the sign-in must
 * not join this account: the match was an extra login email, which nothing ever confirmed. That
 * email is removed, so the person gets an account of their own.
 */
export async function claimByEmail(
	db: D1Database,
	userId: string,
	email: string
): Promise<boolean> {
	const address = email.trim().toLowerCase();
	const account = await db
		.prepare('SELECT email, email_verified_at FROM users WHERE id = ?')
		.bind(userId)
		.first<{ email: string; email_verified_at: string | null }>();
	const decision = emailJoin(
		account?.email.toLowerCase() === address,
		Boolean(account?.email_verified_at)
	);
	if (decision !== 'refuse') {
		// The same address as an extra login email elsewhere was never proven there.
		await db
			.prepare('DELETE FROM user_login_aliases WHERE user_id != ? AND lower(email) = ?')
			.bind(userId, address)
			.run();
	}
	if (decision === 'join') return true;
	if (decision === 'refuse') {
		await db
			.prepare('DELETE FROM user_login_aliases WHERE user_id = ? AND lower(email) = ?')
			.bind(userId, address)
			.run();
		return false;
	}
	await db.batch([
		db
			.prepare(
				`UPDATE users SET password_hash = NULL, github_login = NULL, github_avatar_url = NULL,
				 email_verified_at = datetime('now'), updated_at = CURRENT_TIMESTAMP WHERE id = ?`
			)
			.bind(userId),
		db.prepare('DELETE FROM oauth_accounts WHERE user_id = ?').bind(userId),
		db.prepare('DELETE FROM user_login_aliases WHERE user_id = ?').bind(userId),
		// Its own sessions, and any it opened as somebody else: stopping one of those would hand
		// its maker a new session here.
		db
			.prepare(
				`DELETE FROM sessions WHERE user_id = ?
				 OR (json_valid(data) AND json_extract(data, '$.impersonatorId') = ?)`
			)
			.bind(userId, userId),
		db
			.prepare(
				`UPDATE api_keys SET revoked_at = datetime('now')
				 WHERE created_by = ? AND revoked_at IS NULL`
			)
			.bind(userId)
	]);
	return true;
}

/** Record that a provider confirmed this address, if it is the account's own. */
export async function markEmailConfirmed(
	db: D1Database,
	userId: string,
	email: string | null | undefined
): Promise<void> {
	if (!email) return;
	try {
		await db
			.prepare(
				`UPDATE users SET email_verified_at = COALESCE(email_verified_at, datetime('now'))
				 WHERE id = ? AND lower(email) = ?`
			)
			.bind(userId, email.trim().toLowerCase())
			.run();
	} catch {
		// A sign-in must not fail on this; the account only stays unconfirmed.
	}
}

/*
 * A claim can land while a request from the account's maker is still running. Each write that
 * gives access therefore checks, in the database, that what allowed the request still holds.
 */

/** A batch statement that fails, and so undoes the batch, unless `exists` still finds a row. */
export function requireStill(db: D1Database, exists: string, ...values: unknown[]) {
	// A NULL user_id is refused by the table, which is what stops the batch.
	return db
		.prepare(
			`INSERT INTO sessions (id, user_id, expires_at) SELECT NULL, NULL, NULL
			 WHERE NOT EXISTS (${exists})`
		)
		.bind(...values);
}

export const SESSION_EXISTS = 'SELECT 1 FROM sessions WHERE id = ? AND user_id = ?';

/** True when the account has been confirmed and this provider login is not one of its own. */
export async function shutOut(
	db: D1Database,
	userId: string,
	provider: string,
	providerAccountId: string
): Promise<boolean> {
	const row = await db
		.prepare(
			`SELECT 1 AS shut_out FROM users WHERE id = ? AND email_verified_at IS NOT NULL
			 AND NOT EXISTS (SELECT 1 FROM oauth_accounts
			 WHERE user_id = ? AND provider = ? AND provider_account_id = ?)`
		)
		.bind(userId, userId, provider, providerAccountId)
		.first<{ shut_out?: number }>();
	return Boolean(row?.shut_out);
}
