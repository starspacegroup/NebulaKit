import type { D1Database } from '@cloudflare/workers-types';
import { hashSessionToken } from './db';

// ── HMAC state-cookie signing ────────────────────────────────────────────────
// These lived in session.ts while the SESSION cookie was itself HMAC-signed.
// The opaque-sessions merge removed that scheme (the session cookie is now an
// opaque token verified against the DB), but the OAuth STATE cookie still
// rightly carries a signed payload — signing is this module's concern now.

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const DEV_FALLBACK_SECRET = 'nebulakit-dev-insecure-session-secret';

export function resolveSessionSecret(secret: string | undefined | null): string | null {
	if (secret) return secret;
	if (import.meta.env.DEV) return DEV_FALLBACK_SECRET;
	return null;
}

function bytesToBase64UrlSig(value: ArrayBuffer | Uint8Array): string {
	const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(value: string): ArrayBuffer {
	let normalized = value.replace(/-/g, '+').replace(/_/g, '/');
	while (normalized.length % 4) normalized += '=';
	const binary = atob(normalized);
	const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
	return bytes.buffer;
}

async function importSigningKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign', 'verify']
	);
}

export async function signValue(value: unknown, secret?: string | null): Promise<string> {
	const resolvedSecret = resolveSessionSecret(secret);
	if (!resolvedSecret) {
		throw new Error('SESSION_SECRET is not configured; refusing to issue an unsigned cookie');
	}

	const payload = bytesToBase64UrlSig(encoder.encode(JSON.stringify(value)));
	const signature = await crypto.subtle.sign(
		'HMAC',
		await importSigningKey(resolvedSecret),
		encoder.encode(payload)
	);
	return `${payload}.${bytesToBase64UrlSig(signature)}`;
}

export async function verifySignedValue<T>(
	value: string | undefined | null,
	secret?: string | null
): Promise<T | null> {
	const resolvedSecret = resolveSessionSecret(secret);
	if (!value || !resolvedSecret) return null;

	const parts = value.split('.');
	if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
	const [payload, signature] = parts;

	try {
		const signatureBytes = base64UrlToBytes(signature);
		if (bytesToBase64UrlSig(signatureBytes) !== signature) return null;
		const valid = await crypto.subtle.verify(
			'HMAC',
			await importSigningKey(resolvedSecret),
			signatureBytes,
			encoder.encode(payload)
		);
		if (!valid) return null;
		return JSON.parse(decoder.decode(base64UrlToBytes(payload))) as T;
	} catch {
		return null;
	}
}

export type OAuthProvider = 'github' | 'discord' | 'google';
export type OAuthIntent = 'login' | 'link';

export interface OAuthStatePayload {
	provider: OAuthProvider;
	state: string;
	intent: OAuthIntent;
	userId?: string;
	issuedAt: number;
}

const OAUTH_STATE_MAX_AGE_SECONDS = 10 * 60;

function createOpaqueState(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Cookie tossing: a signed state cookie alone does not stop a sibling subdomain
 * from planting a VALID cookie it obtained by starting its own real sign-in.
 * On https the cookie is therefore `__Host-oauth_state_<provider>` — browsers
 * refuse that name unless it is Secure, Path=/ and has no Domain, so no other
 * host can set or overwrite it — and callbacks read ONLY that name on https.
 * Plain http (local dev) cannot use the prefix and keeps the unprefixed name.
 */
export function isSecureOrigin(url: URL): boolean {
	return url.protocol === 'https:';
}

export function oauthStateCookieName(provider: OAuthProvider, url: URL): string {
	return isSecureOrigin(url) ? `__Host-oauth_state_${provider}` : `oauth_state_${provider}`;
}

export function oauthStateCookiePath(provider: OAuthProvider, url: URL): string {
	return isSecureOrigin(url) ? '/' : `/api/auth/${provider}/callback`;
}

/** Read the state cookie under the one name valid for this origin. */
export function readOAuthStateCookie(
	provider: OAuthProvider,
	cookies: { get(name: string): string | undefined },
	url: URL
): string | undefined {
	return cookies.get(oauthStateCookieName(provider, url));
}

/** Clear the state cookie with the same name/path/secure it was set with. */
export function clearOAuthStateCookie(
	provider: OAuthProvider,
	cookies: { delete(name: string, options: { path: string; secure?: boolean }): void },
	url: URL
): void {
	cookies.delete(oauthStateCookieName(provider, url), {
		path: oauthStateCookiePath(provider, url),
		secure: isSecureOrigin(url)
	});
}

export async function createOAuthState(
	provider: OAuthProvider,
	intent: OAuthIntent,
	userId: string | undefined,
	secret?: string | null
): Promise<{ state: string; cookie: string }> {
	const state = createOpaqueState();
	const payload: OAuthStatePayload = {
		provider,
		state,
		intent,
		...(intent === 'link' && userId ? { userId } : {}),
		issuedAt: Date.now()
	};
	return { state, cookie: await signValue(payload, secret) };
}

export async function verifyOAuthState(
	provider: OAuthProvider,
	state: string | undefined | null,
	cookie: string | undefined | null,
	secret?: string | null
): Promise<OAuthStatePayload | null> {
	if (!state) return null;
	const payload = await verifySignedValue<OAuthStatePayload>(cookie, secret);
	if (
		!payload ||
		payload.provider !== provider ||
		payload.state !== state ||
		(payload.intent !== 'login' && payload.intent !== 'link') ||
		typeof payload.issuedAt !== 'number' ||
		Date.now() - payload.issuedAt > OAUTH_STATE_MAX_AGE_SECONDS * 1000 ||
		payload.issuedAt > Date.now() + 60_000 ||
		(payload.intent === 'link' && !payload.userId)
	) {
		return null;
	}
	return payload;
}

export async function consumeOAuthState(
	provider: OAuthProvider,
	state: string | undefined | null,
	cookies: OAuthStateCookies,
	url: URL,
	secret?: string | null
): Promise<OAuthStatePayload | null> {
	const cookie = readOAuthStateCookie(provider, cookies, url);
	clearOAuthStateCookie(provider, cookies, url);
	return verifyOAuthState(provider, state, cookie, secret);
}

interface StoredOAuthTransaction {
	intent: OAuthIntent;
	user_id: string | null;
	session_id: string | null;
}

interface OAuthStateCookies {
	get(name: string): string | undefined;
	delete(name: string, options: { path: string; secure?: boolean }): void;
}

/**
 * Drop transactions that can never be consumed again: already-consumed rows and
 * anything past its expiry. Both are dead weight — `verifyOAuthTransaction` and
 * `consumeOAuthTransaction` already refuse them — so removing them cannot widen
 * the replay window. Best-effort by design: a failed prune is logged, not thrown,
 * because it must not turn a housekeeping problem into a failed sign-in.
 */
export async function pruneOAuthTransactions(db: D1Database): Promise<void> {
	try {
		await db
			.prepare(
				`DELETE FROM oauth_transactions
				 WHERE consumed_at IS NOT NULL
				    OR datetime(expires_at) <= CURRENT_TIMESTAMP`
			)
			.run();
	} catch {
		console.error('Failed to prune OAuth transactions');
	}
}

/** Persist a state digest before redirecting to the provider. */
export async function createOAuthTransaction(
	db: D1Database,
	provider: OAuthProvider,
	intent: OAuthIntent,
	userId: string | undefined,
	boundSessionToken: string | undefined,
	secret?: string | null
): Promise<{ state: string; cookie: string }> {
	if (intent === 'link' && (!userId || !boundSessionToken)) {
		throw new Error('OAuth link transactions require an authenticated user and session');
	}

	const issued = await createOAuthState(provider, intent, userId, secret);
	const stateId = await hashSessionToken(issued.state);
	const sessionId = boundSessionToken ? await hashSessionToken(boundSessionToken) : null;
	const expiresAt = new Date(Date.now() + OAUTH_STATE_MAX_AGE_SECONDS * 1000).toISOString();

	// Every anonymous OAuth init inserts a row, and consumption only stamps
	// consumed_at — without this the table grows without bound for visitors who
	// never complete provider login. Prune on the same path that creates rows so
	// retention stays self-limiting with no scheduled job. A prune failure must
	// never block a sign-in, so it is best-effort.
	await pruneOAuthTransactions(db);

	await db
		.prepare(
			`INSERT INTO oauth_transactions
			 (id, provider, intent, user_id, session_id, expires_at)
			 VALUES (?, ?, ?, ?, ?, ?)`
		)
		.bind(
			stateId,
			provider,
			intent,
			intent === 'link' ? userId : null,
			intent === 'link' ? sessionId : null,
			expiresAt
		)
		.run();

	return issued;
}

/**
 * Verify the double-submit cookie and atomically consume the matching D1 row.
 * A copied browser cookie cannot replay the transaction after this update.
 */
async function validateTransactionBinding(
	payload: OAuthStatePayload,
	stored: StoredOAuthTransaction | null,
	boundSessionToken?: string
): Promise<OAuthStatePayload | null> {
	if (!stored || stored.intent !== payload.intent) return null;
	if (payload.intent === 'login') {
		return stored.user_id === null && stored.session_id === null ? payload : null;
	}

	if (!payload.userId || !boundSessionToken) return null;
	const boundSessionId = await hashSessionToken(boundSessionToken);
	return stored.user_id === payload.userId && stored.session_id === boundSessionId ? payload : null;
}

/** Validate an unexpired, unused transaction without preventing a provider-authentication retry. */
export async function verifyOAuthTransaction(
	db: D1Database,
	provider: OAuthProvider,
	state: string | undefined | null,
	cookies: OAuthStateCookies,
	url: URL,
	secret?: string | null,
	boundSessionToken?: string
): Promise<OAuthStatePayload | null> {
	const payload = await verifyOAuthState(
		provider,
		state,
		readOAuthStateCookie(provider, cookies, url),
		secret
	);
	if (!payload) return null;

	const stateId = await hashSessionToken(payload.state);
	const stored = await db
		.prepare(
			`SELECT intent, user_id, session_id
			 FROM oauth_transactions
			 WHERE id = ?
			   AND provider = ?
			   AND consumed_at IS NULL
			   AND datetime(expires_at) > CURRENT_TIMESTAMP`
		)
		.bind(stateId, provider)
		.first<StoredOAuthTransaction>();

	return validateTransactionBinding(payload, stored, boundSessionToken);
}

/**
 * Atomically consume a previously validated transaction after token exchange.
 * Only one concurrent callback can cross this replay boundary.
 */
export async function consumeOAuthTransaction(
	db: D1Database,
	provider: OAuthProvider,
	state: string | undefined | null,
	cookies: OAuthStateCookies,
	url: URL,
	secret?: string | null,
	boundSessionToken?: string
): Promise<OAuthStatePayload | null> {
	const payload = await verifyOAuthState(
		provider,
		state,
		readOAuthStateCookie(provider, cookies, url),
		secret
	);
	if (!payload) return null;

	const stateId = await hashSessionToken(payload.state);
	const stored = await db
		.prepare(
			`UPDATE oauth_transactions
			 SET consumed_at = CURRENT_TIMESTAMP
			 WHERE id = ?
			   AND provider = ?
			   AND consumed_at IS NULL
			   AND datetime(expires_at) > CURRENT_TIMESTAMP
			 RETURNING intent, user_id, session_id`
		)
		.bind(stateId, provider)
		.first<StoredOAuthTransaction>();
	clearOAuthStateCookie(provider, cookies, url);

	return validateTransactionBinding(payload, stored, boundSessionToken);
}

export const oauthStateCookieOptions = (provider: OAuthProvider, url: URL) => ({
	path: oauthStateCookiePath(provider, url),
	httpOnly: true,
	sameSite: 'lax' as const,
	secure: isSecureOrigin(url),
	maxAge: OAUTH_STATE_MAX_AGE_SECONDS
});
