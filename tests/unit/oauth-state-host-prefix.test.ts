import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
	clearOAuthStateCookie,
	consumeOAuthTransaction,
	createOAuthTransaction,
	oauthStateCookieName,
	oauthStateCookieOptions,
	readOAuthStateCookie,
	verifyOAuthTransaction,
	type OAuthProvider
} from '../../src/lib/utils/oauth-state';

// Cookie tossing: a sibling subdomain can start its own real sign-in and plant
// that VALID signed cookie in a victim's browser under the unprefixed name.
// On https only `__Host-oauth_state_<provider>` (Secure, Path=/, no Domain) is
// read, and no other host can set that name.

const SECRET = 'session-secret';
const HTTPS = new URL('https://app.example.com/api/auth/github/callback');
const HTTP = new URL('http://localhost:4277/api/auth/github/callback');
const providers: OAuthProvider[] = ['github', 'discord', 'google'];

/** One-row DB: INSERT stores, SELECT reads, UPDATE ... RETURNING consumes once. */
function oneRowDb() {
	let row: { intent: string; user_id: null; session_id: null; consumed: boolean } | null = null;
	return {
		prepare: vi.fn((sql: string) => ({
			bind: vi.fn(() => ({
				run: vi.fn(async () => {
					if (sql.includes('INSERT INTO oauth_transactions')) {
						row = { intent: 'login', user_id: null, session_id: null, consumed: false };
					}
					return { success: true };
				}),
				first: vi.fn(async () => {
					if (!row || row.consumed) return null;
					if (sql.includes('SET consumed_at')) row.consumed = true;
					return { intent: row.intent, user_id: row.user_id, session_id: row.session_id };
				})
			}))
		}))
	};
}

function jar(entries: Record<string, string>) {
	const store = new Map(Object.entries(entries));
	return {
		store,
		get: vi.fn((name: string) => store.get(name)),
		delete: vi.fn((name: string) => void store.delete(name))
	};
}

describe('OAuth state cookie __Host- prefix', () => {
	it.each(providers)('names and scopes the %s cookie by origin', (provider) => {
		expect(oauthStateCookieName(provider, HTTPS)).toBe(`__Host-oauth_state_${provider}`);
		expect(oauthStateCookieOptions(provider, HTTPS)).toMatchObject({
			path: '/',
			secure: true,
			httpOnly: true,
			sameSite: 'lax'
		});
		expect(oauthStateCookieOptions(provider, HTTPS)).not.toHaveProperty('domain');
		expect(oauthStateCookieName(provider, HTTP)).toBe(`oauth_state_${provider}`);
		expect(oauthStateCookieOptions(provider, HTTP)).toMatchObject({
			path: `/api/auth/${provider}/callback`,
			secure: false
		});
	});

	it.each(providers)(
		'rejects a valid but unprefixed (tossed) %s cookie on https',
		async (provider) => {
			const db = oneRowDb();
			const issued = await createOAuthTransaction(
				db as never,
				provider,
				'login',
				undefined,
				undefined,
				SECRET
			);
			const tossed = jar({ [`oauth_state_${provider}`]: issued.cookie });
			await expect(
				verifyOAuthTransaction(db as never, provider, issued.state, tossed, HTTPS, SECRET)
			).resolves.toBeNull();
			await expect(
				consumeOAuthTransaction(db as never, provider, issued.state, tossed, HTTPS, SECRET)
			).resolves.toBeNull();
		}
	);

	it.each(providers)('accepts the prefixed %s cookie on https, once', async (provider) => {
		const db = oneRowDb();
		const issued = await createOAuthTransaction(
			db as never,
			provider,
			'login',
			undefined,
			undefined,
			SECRET
		);
		const name = `__Host-oauth_state_${provider}`;
		const cookies = jar({ [name]: issued.cookie });
		await expect(
			verifyOAuthTransaction(db as never, provider, issued.state, cookies, HTTPS, SECRET)
		).resolves.toMatchObject({ intent: 'login', provider });
		await expect(
			consumeOAuthTransaction(db as never, provider, issued.state, cookies, HTTPS, SECRET)
		).resolves.toMatchObject({ intent: 'login', provider });
		expect(cookies.delete).toHaveBeenCalledWith(name, { path: '/', secure: true });

		// Replay with a copied cookie: the row is consumed, so it fails.
		const copied = jar({ [name]: issued.cookie });
		await expect(
			consumeOAuthTransaction(db as never, provider, issued.state, copied, HTTPS, SECRET)
		).resolves.toBeNull();
	});

	it('keeps the unprefixed cookie working on plain http for local dev', async () => {
		const db = oneRowDb();
		const issued = await createOAuthTransaction(
			db as never,
			'github',
			'login',
			undefined,
			undefined,
			SECRET
		);
		const cookies = jar({ oauth_state_github: issued.cookie });
		await expect(
			consumeOAuthTransaction(db as never, 'github', issued.state, cookies, HTTP, SECRET)
		).resolves.toMatchObject({ intent: 'login' });
		expect(cookies.delete).toHaveBeenCalledWith('oauth_state_github', {
			path: '/api/auth/github/callback',
			secure: false
		});
	});

	it('the callback routes answer invalid_state to a tossed cookie on https', async () => {
		for (const provider of providers) {
			const db = oneRowDb();
			const issued = await createOAuthTransaction(
				db as never,
				provider,
				'login',
				undefined,
				undefined,
				SECRET
			);
			const mod = await import(`../../src/routes/api/auth/${provider}/callback/+server.ts`);
			const run = (cookies: ReturnType<typeof jar>) =>
				mod
					.GET({
						url: new URL(
							`https://app.example.com/api/auth/${provider}/callback?code=c&state=${issued.state}`
						),
						cookies,
						platform: { env: { DB: db, SESSION_SECRET: SECRET } },
						locals: {},
						request: new Request('https://app.example.com/')
					} as never)
					.then(
						() => '',
						(e: { location?: string }) => e?.location ?? String(e)
					);
			expect(await run(jar({ [`oauth_state_${provider}`]: issued.cookie, session: 'x' }))).toBe(
				'/auth/login?error=invalid_state'
			);
			expect(await run(jar({ [`__Host-oauth_state_${provider}`]: issued.cookie }))).not.toBe(
				'/auth/login?error=invalid_state'
			);
		}
	});

	it('property: https reads only the __Host- name; http only the plain name', () => {
		fc.assert(
			fc.property(
				fc.constantFrom(...providers),
				fc.domain(),
				fc.boolean(),
				fc.string(),
				fc.string(),
				(provider, host, secure, prefixedValue, plainValue) => {
					const url = new URL(`${secure ? 'https' : 'http'}://${host}/x`);
					const cookies = jar({
						[`__Host-oauth_state_${provider}`]: prefixedValue,
						[`oauth_state_${provider}`]: plainValue
					});
					const read = readOAuthStateCookie(provider, cookies, url);
					expect(read).toBe(secure ? prefixedValue : plainValue);

					const options = oauthStateCookieOptions(provider, url);
					const name = oauthStateCookieName(provider, url);
					expect(name.startsWith('__Host-')).toBe(secure);
					if (secure) expect(options).toMatchObject({ path: '/', secure: true });

					clearOAuthStateCookie(provider, cookies, url);
					expect(cookies.delete).toHaveBeenCalledWith(name, {
						path: options.path,
						secure: options.secure
					});
				}
			)
		);
	});
});
