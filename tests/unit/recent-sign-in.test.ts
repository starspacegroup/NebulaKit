import { webcrypto } from 'node:crypto';
import type { D1Database } from '@cloudflare/workers-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { finalizeOAuthLogin } from '../../src/lib/server/oauth-finalization';
import { FRESH_SIGN_IN_SECONDS, mayAddLogin } from '../../src/lib/server/password-change';
import { createAuthSession } from '../../src/lib/utils/db';
import { createSessionUser, justSignedIn } from '../../src/lib/utils/session';
import { GET as discordCallback } from '../../src/routes/api/auth/discord/callback/+server';
import { GET as discordStart } from '../../src/routes/api/auth/discord/+server';
import { GET as githubCallback } from '../../src/routes/api/auth/github/callback/+server';
import { GET as githubStart } from '../../src/routes/api/auth/github/+server';
import { GET as googleCallback } from '../../src/routes/api/auth/google/callback/+server';
import { GET as googleStart } from '../../src/routes/api/auth/google/+server';
import { createSqliteD1 } from '../helpers/sqlite-d1';

const user = createSessionUser({ id: 'u1', email: 'u1@example.com' });
const REFUSED = { status: 302, location: '/profile?error=sign_in_again' };

beforeEach(() => {
	vi.stubGlobal('crypto', webcrypto as Crypto);
});

async function database() {
	const db = createSqliteD1();
	await db
		.prepare('INSERT INTO users (id, email) VALUES (?, ?)')
		.bind('u1', 'u1@example.com')
		.run();
	return db;
}

const old = () => ({
	...user,
	signedInAt: Math.floor(Date.now() / 1000) - FRESH_SIGN_IN_SECONDS - 60
});

function platform(db: D1Database) {
	return {
		env: {
			DB: db,
			SESSION_SECRET: 'test-secret',
			GITHUB_CLIENT_ID: 'id',
			GITHUB_CLIENT_SECRET: 's',
			DISCORD_CLIENT_ID: 'id',
			DISCORD_CLIENT_SECRET: 's',
			GOOGLE_CLIENT_ID: 'id',
			GOOGLE_CLIENT_SECRET: 's'
		}
	} as unknown as App.Platform;
}

function jar(session: string) {
	const values = new Map([['session', session]]);
	return {
		get: (name: string) => values.get(name),
		set: (name: string, value: string) => void values.set(name, value),
		delete: (name: string) => void values.delete(name)
	};
}

/** Where a route redirected to. */
async function redirectOf(run: () => unknown): Promise<{ status: number; location: string }> {
	try {
		await run();
	} catch (thrown) {
		return thrown as { status: number; location: string };
	}
	throw new Error('expected a redirect');
}

describe.each([
	['github', githubStart, githubCallback],
	['discord', discordStart, discordCallback],
	['google', googleStart, googleCallback]
] as const)('linking %s needs a recent sign-in', (name, start, callback) => {
	const event = (db: D1Database, cookies: ReturnType<typeof jar>, query: string) =>
		({
			platform: platform(db),
			cookies,
			locals: { user },
			url: new URL(`http://localhost/api/auth/${name}${query}`),
			request: new Request('http://localhost/')
		}) as never;

	it('refuses to start from an old session', async () => {
		const db = await database();
		const cookies = jar(await createAuthSession(db, old()));
		expect(await redirectOf(() => start(event(db, cookies, '?mode=link')))).toMatchObject(REFUSED);
	});

	it('refuses the callback if the sign-in ran out on the way', async () => {
		const db = await database();
		const cookies = jar(await createAuthSession(db, justSignedIn(user)));
		const away = await redirectOf(() => start(event(db, cookies, '?mode=link')));
		const state = new URL(away.location).searchParams.get('state');
		await db.prepare('UPDATE sessions SET data = ?').bind(JSON.stringify(old())).run();
		expect(
			await redirectOf(() =>
				callback(event(db, cookies, `/callback?code=c&state=${encodeURIComponent(state!)}`))
			)
		).toMatchObject(REFUSED);
	});
});

describe('the sign-in time', () => {
	// The test DOM hides Set-Cookie, so read the one session left from the table.
	const finish = async (db: D1Database, current: string | undefined, linked?: 'github') => {
		await finalizeOAuthLogin({
			db,
			platform: platform(db),
			url: new URL('http://localhost/'),
			userId: 'u1',
			currentSessionToken: current,
			linkedProvider: linked
		});
		const rows = await db.prepare('SELECT data FROM sessions').all<{ data: string }>();
		expect(rows.results).toHaveLength(1);
		await db.prepare('DELETE FROM sessions').run();
		return JSON.parse(rows.results[0].data) as { signedInAt?: number };
	};

	it('is set by signing in and only carried over by linking', async () => {
		const db = await database();
		const signedIn = await finish(db, undefined);
		expect(Date.now() / 1000 - signedIn.signedInAt!).toBeLessThan(60);

		const before = old();
		const linked = await finish(db, await createAuthSession(db, before), 'github');
		expect(linked.signedInAt).toBe(before.signedInAt);
		expect(await mayAddLogin(db, await createAuthSession(db, { ...user, ...linked }))).toBe(false);
	});

	it('is missing without a session', async () => {
		expect(await mayAddLogin(await database(), undefined)).toBe(false);
	});
});
