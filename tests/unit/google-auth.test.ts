import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import type { D1Database } from '@cloudflare/workers-types';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import {
	googleAvatarUrl,
	googleDisplayName,
	googleEmailPolicy,
	googleEmailVerified,
	googleSubject
} from '../../src/lib/utils/google-identity';
import {
	getConfiguredAuthProviders,
	isAuthProvider
} from '../../src/lib/utils/auth-provider-config';
import { createOAuthTransaction } from '../../src/lib/utils/oauth-state';
import { createAuthSession } from '../../src/lib/utils/db';
import { createSessionUser, justSignedIn } from '../../src/lib/utils/session';
import { GET as begin } from '../../src/routes/api/auth/google/+server';
import { GET as callback } from '../../src/routes/api/auth/google/callback/+server';

describe('google identity rules (properties)', () => {
	it('matches an existing account only on a verified address', () => {
		fc.assert(
			fc.property(
				fc.emailAddress(),
				fc.boolean(),
				fc.stringMatching(/^\d{10,21}$/),
				(email, ok, sub) => {
					const p = googleEmailPolicy({ sub, email, email_verified: ok });
					expect(p.matchEmail).toBe(ok ? email.toLowerCase() : null);
					expect(p.newAccountEmail).toBe(ok ? email.toLowerCase() : `google_${sub}@google.local`);
				}
			)
		);
		expect(
			googleEmailPolicy({ sub: '1234567', email: 'not an email', email_verified: true }).matchEmail
		).toBeNull();
		expect(googleEmailPolicy({}).newAccountEmail).toBe('google_unknown@google.local');
		expect(googleEmailVerified({ email_verified: 'true' })).toBe(true);
		expect(googleEmailVerified({ email_verified: 'yes' })).toBe(false);
	});

	it('trusts only a sane subject and Google-hosted https pictures', () => {
		expect(googleSubject({ sub: '123456789' })).toBe('123456789');
		for (const bad of [undefined, 5, '', 'abc', '12', "1'; DROP", '1'.repeat(60)])
			expect(googleSubject({ sub: bad })).toBeNull();
		expect(googleAvatarUrl({ picture: 'https://lh3.googleusercontent.com/a/x=s96' })).toContain(
			'lh3.'
		);
		for (const bad of [
			'http://lh3.googleusercontent.com/a',
			'https://evil.example/a',
			'https://googleusercontent.com.evil.example/a',
			'javascript:alert(1)',
			'nonsense',
			'',
			null
		])
			expect(googleAvatarUrl({ picture: bad })).toBeNull();
		expect(googleDisplayName({ name: ' Ada ' })).toBe('Ada');
		expect(googleDisplayName({ email: 'ada@x.co' })).toBe('ada');
		expect(googleDisplayName({})).toBe('Google user');
	});
});

describe('provider configuration', () => {
	it('is off until configured, from env or the sealed KV record', async () => {
		expect(isAuthProvider('google')).toBe(true);
		expect(isAuthProvider('twitter')).toBe(false);
		expect((await getConfiguredAuthProviders({ env: {} } as never)).google).toBe(false);
		expect(
			(
				await getConfiguredAuthProviders({
					env: { GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's' }
				} as never)
			).google
		).toBe(true);
	});
});

let db: D1Database;
const SECRET = 'a'.repeat(40);
const env = (extra: object = {}) => ({
	env: {
		DB: db,
		SESSION_SECRET: SECRET,
		GOOGLE_CLIENT_ID: 'cid',
		GOOGLE_CLIENT_SECRET: 'csec',
		...extra
	}
});

function jar(initial: Record<string, string> = {}) {
	const values = { ...initial };
	return {
		get: (n: string) => values[n],
		set: (n: string, v: string) => void (values[n] = v),
		delete: (n: string) => void delete values[n]
	};
}

beforeEach(() => {
	db = createSqliteD1();
	vi.unstubAllGlobals();
});

describe('GET /api/auth/google', () => {
	const run = (platform: object, search = '', cookies = jar(), user?: object) =>
		begin({
			platform,
			url: new URL(`https://x.example/api/auth/google${search}`),
			cookies,
			locals: { user },
			request: new Request('https://x.example/')
		} as never);

	it('sends the browser to Google with a stored one-time state', async () => {
		const cookies = jar();
		const res: any = await Promise.resolve(run(env(), '', cookies)).catch((e) => e);
		expect(res.status).toBe(302);
		const to = new URL(res.location);
		expect(to.origin + to.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
		expect(to.searchParams.get('client_id')).toBe('cid');
		expect(to.searchParams.get('scope')).toBe('openid email profile');
		expect(to.searchParams.get('redirect_uri')).toBe('https://x.example/api/auth/google/callback');
		expect(cookies.get('__Host-oauth_state_google')).toBeTruthy();
		const row = await db.prepare('SELECT provider, intent FROM oauth_transactions').first<any>();
		expect(row).toEqual({ provider: 'google', intent: 'login' });
	});

	it('is not available until configured, and linking needs a live session', async () => {
		await expect(run(env({ GOOGLE_CLIENT_ID: undefined }))).rejects.toMatchObject({
			location: '/setup?error=oauth_not_configured'
		});
		await expect(run(env(), '?mode=link')).rejects.toMatchObject({
			location: '/auth/login?error=authentication_required'
		});
		await expect(
			run(env(), '?mode=link', jar({ session: 'nope' }), { id: 'u' })
		).rejects.toMatchObject({
			location: '/auth/login?error=authentication_required'
		});
		await expect(
			run({ env: { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' } })
		).rejects.toMatchObject({
			status: 503
		});
	});
});

describe('GET /api/auth/google/callback', () => {
	async function start() {
		const cookies = jar();
		const { state, cookie } = await createOAuthTransaction(
			db,
			'google',
			'login',
			undefined,
			undefined,
			SECRET
		);
		cookies.set('__Host-oauth_state_google', cookie);
		return { state, cookies };
	}
	function google(profile: object, tokenOk = true) {
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: unknown) => {
				const u = String(input);
				if (u.includes('oauth2.googleapis.com'))
					return tokenOk
						? new Response(JSON.stringify({ access_token: 'at' }))
						: new Response('no', { status: 400 });
				return new Response(JSON.stringify(profile));
			})
		);
	}
	const run = (
		state: string | null,
		cookies: ReturnType<typeof jar>,
		platform: object = env(),
		code: string | null = 'c'
	) =>
		callback({
			url: new URL(
				`https://x.example/api/auth/google/callback?${code ? `code=${code}&` : ''}${state ? `state=${state}` : ''}`
			),
			cookies,
			platform,
			locals: {},
			request: new Request('https://x.example/')
		} as never);

	const PROFILE = {
		sub: '1234567890',
		email: 'Ada@Example.com',
		email_verified: true,
		name: 'Ada'
	};
	const users = async () =>
		(await db.prepare('SELECT id, email, name FROM users').all<any>()).results;

	it('signs a new person in, once, and rejects replays', async () => {
		google(PROFILE);
		const { state, cookies } = await start();
		const res = await run(state, cookies);
		expect(res.status).toBe(302);
		expect(await users()).toEqual([
			{ id: 'google_1234567890', email: 'ada@example.com', name: 'Ada' }
		]);
		expect((await db.prepare('SELECT provider FROM oauth_accounts').first<any>()).provider).toBe(
			'google'
		);
		await expect(
			run(
				state,
				jar({ '__Host-oauth_state_google': cookies.get('__Host-oauth_state_google') ?? 'x' })
			)
		).rejects.toMatchObject({
			location: '/auth/login?error=invalid_state'
		});
	});

	it('links a verified address to the existing account, never an unverified one', async () => {
		await db
			.prepare("INSERT INTO users (id, email, name) VALUES ('u1', 'ada@example.com', 'Ada')")
			.run();
		google({ ...PROFILE, email_verified: false });
		let s = await start();
		await run(s.state, s.cookies);
		expect((await users()).map((u: any) => u.id).sort()).toEqual(['google_1234567890', 'u1']);
		expect((await users()).find((u: any) => u.id === 'google_1234567890').email).toBe(
			'google_1234567890@google.local'
		);
	});

	it('clears every earlier way into an unconfirmed account it claims', async () => {
		await db
			.prepare(
				"INSERT INTO users (id, email, name, password_hash) VALUES ('u1', 'ada@example.com', 'Ada', 'planted')"
			)
			.run();
		await db
			.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s', 'u1', '2099-01-01')")
			.run();
		google(PROFILE);
		const s = await start();
		await run(s.state, s.cookies);
		const user = await db
			.prepare('SELECT password_hash, email_verified_at FROM users WHERE id = ?')
			.bind('u1')
			.first<any>();
		expect(user.password_hash).toBeNull();
		expect(user.email_verified_at).toBeTruthy();
		expect(await db.prepare("SELECT id FROM sessions WHERE id = 's'").first()).toBeNull();
	});

	it('merges onto the account that owns a verified address', async () => {
		await db
			.prepare("INSERT INTO users (id, email, name) VALUES ('u1', 'ada@example.com', 'Ada')")
			.run();
		google(PROFILE);
		const s = await start();
		await run(s.state, s.cookies);
		expect((await users()).map((u: any) => u.id)).toEqual(['u1']);
	});

	it('refuses forged or missing state, missing code, bad token, bad profile', async () => {
		google(PROFILE);
		const s = await start();
		await expect(run('forged', s.cookies)).rejects.toMatchObject({
			location: '/auth/login?error=invalid_state'
		});
		await expect(run(s.state, jar())).rejects.toMatchObject({
			location: '/auth/login?error=invalid_state'
		});
		await expect(run(s.state, s.cookies, env(), null)).rejects.toMatchObject({
			location: '/auth/login?error=no_code'
		});
		google(PROFILE, false);
		await expect(run(s.state, s.cookies)).rejects.toMatchObject({
			location: '/auth/login?error=token_exchange_failed'
		});
		google({ sub: 'bad' });
		await expect(run(s.state, s.cookies)).rejects.toMatchObject({
			location: '/auth/login?error=user_fetch_failed'
		});
		const fresh = await start();
		await expect(
			run(fresh.state, fresh.cookies, env({ GOOGLE_CLIENT_SECRET: undefined }))
		).rejects.toMatchObject({ location: '/auth/login?error=not_configured' });
		expect(await users()).toEqual([]);
	});

	it('without a database, says why', async () => {
		const noDb = { env: { SESSION_SECRET: SECRET } };
		await expect(run('x', jar(), noDb)).rejects.toMatchObject({
			location: '/auth/login?error=invalid_state'
		});
	});

	it('honours the access gate for new accounts', async () => {
		await db
			.prepare("INSERT INTO site_settings (key, value) VALUES ('access_allow_signups', 'false')")
			.run();
		google(PROFILE);
		const s = await start();
		await expect(run(s.state, s.cookies)).rejects.toMatchObject({
			location: '/auth/login?error=signups_closed'
		});
		expect(await users()).toEqual([]);
	});

	it('turns a provider crash into oauth_failed', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new Error('boom');
			})
		);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const s = await start();
		await expect(run(s.state, s.cookies)).rejects.toMatchObject({
			location: '/auth/login?error=oauth_failed'
		});
	});

	it('says oauth_failed, not invalid_state, when the database is gone but the browser state is real', async () => {
		const { state, cookies } = await start();
		await expect(run(state, cookies, { env: { SESSION_SECRET: SECRET } })).rejects.toMatchObject({
			location: '/auth/login?error=oauth_failed'
		});
	});

	it('refuses a token answer with no access token, and a failed profile fetch', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify({})))
		);
		let s = await start();
		await expect(run(s.state, s.cookies)).rejects.toMatchObject({
			location: '/auth/login?error=no_access_token'
		});
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: unknown) =>
				String(input).includes('oauth2.googleapis.com')
					? new Response(JSON.stringify({ access_token: 'at' }))
					: new Response('no', { status: 500 })
			)
		);
		s = await start();
		await expect(run(s.state, s.cookies)).rejects.toMatchObject({
			location: '/auth/login?error=user_fetch_failed'
		});
		expect(await users()).toEqual([]);
	});

	it('refuses a link callback unless the signed-in user is the one who started it', async () => {
		google(PROFILE);
		await db
			.prepare("INSERT INTO users (id, email, name) VALUES ('u1', 'u1@example.com', 'U1')")
			.run();
		// Linking needs a recent sign-in, so the session must record one.
		const token = await createAuthSession(
			db,
			justSignedIn(createSessionUser({ id: 'u1', email: 'u1@example.com' }))
		);
		const cookies = jar({ session: token });
		const { state, cookie } = await createOAuthTransaction(
			db,
			'google',
			'link',
			'u1',
			token,
			SECRET
		);
		cookies.set('__Host-oauth_state_google', cookie);
		const callWith = (user: object | undefined) =>
			callback({
				url: new URL(`https://x.example/api/auth/google/callback?code=c&state=${state}`),
				cookies,
				platform: env(),
				locals: { user },
				request: new Request('https://x.example/')
			} as never);
		await expect(callWith({ id: 'someone-else' })).rejects.toMatchObject({
			location: '/auth/login?error=invalid_state'
		});
		await expect(callWith(undefined)).rejects.toMatchObject({
			location: '/auth/login?error=invalid_state'
		});
		// The right user links the Google identity to their own account.
		const ok: any = await Promise.resolve(callWith({ id: 'u1' })).catch((e: unknown) => e);
		expect(ok.status).toBe(302);
		const linked = await db
			.prepare("SELECT user_id FROM oauth_accounts WHERE provider = 'google'")
			.first<any>();
		expect(linked?.user_id).toBe('u1');
	});
});
