/** The account's maker has a request running while the address owner claims the account. */
import { webcrypto } from 'node:crypto';
import type { D1Database } from '@cloudflare/workers-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimByEmail } from '../../src/lib/server/email-claim';
import { finalizeOAuthLogin } from '../../src/lib/server/oauth-finalization';
import { reconcileOAuthAccount } from '../../src/lib/server/oauth-account';
import { createAuthSession } from '../../src/lib/utils/db';
import { hashPassword } from '../../src/lib/utils/passwords';
import { createSessionUser, justSignedIn } from '../../src/lib/utils/session';
import { POST as login } from '../../src/routes/api/auth/login/+server';
import { POST as merge } from '../../src/routes/api/auth/merge/+server';
import { POST as password } from '../../src/routes/api/auth/password/+server';
import { POST as signup } from '../../src/routes/api/auth/signup/+server';
import { createSqliteD1 } from '../helpers/sqlite-d1';

const EMAIL = 'victim@example.com';
const OLD = 'Planted-Passw0rd!';
const user = createSessionUser({ id: 'first', email: EMAIL });

beforeEach(() => {
	vi.stubGlobal('crypto', webcrypto as Crypto);
});

async function account() {
	const db = createSqliteD1();
	await db
		.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)')
		.bind('first', EMAIL, await hashPassword(OLD))
		.run();
	const session = await createAuthSession(db, justSignedIn(user));
	return { db, session };
}

/** The same database, with the claim landing just before the first statement matching `at`. */
function claimedBefore(db: D1Database, at: RegExp): D1Database {
	let done = false;
	const late = (statement: ReturnType<D1Database['prepare']>): typeof statement =>
		new Proxy(statement, {
			get(target, key) {
				const value = Reflect.get(target, key);
				if (key === 'bind') return (...args: unknown[]) => late(value.apply(target, args));
				if (key !== 'run' && key !== 'first') return value;
				return async (...args: unknown[]) => {
					if (!done) {
						done = true;
						await claimByEmail(db, 'first', EMAIL);
					}
					return value.apply(target, args);
				};
			}
		});
	return new Proxy(db, {
		get(target, key) {
			if (key === 'prepare') {
				return (sql: string) => (at.test(sql) ? late(target.prepare(sql)) : target.prepare(sql));
			}
			const value = Reflect.get(target, key);
			return typeof value === 'function' ? value.bind(target) : value;
		}
	});
}

function event(db: D1Database, session: string, body: unknown) {
	return {
		platform: { env: { DB: db } },
		locals: { user },
		cookies: { get: () => session },
		url: new URL('http://localhost/'),
		request: new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) })
	} as never;
}

const count = async (db: D1Database, sql: string) =>
	(await db.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<{ n: number }>())!.n;

describe('a request still running when the address is claimed', () => {
	it('cannot set a password', async () => {
		const { db, session } = await account();
		const late = claimedBefore(db, /SET password_hash = \?/);
		await expect(
			password(
				event(late, session, {
					currentPassword: OLD,
					password: 'Another-Passw0rd!',
					confirmPassword: 'Another-Passw0rd!'
				})
			)
		).rejects.toMatchObject({ status: 401 });
		expect(await count(db, 'users WHERE password_hash IS NOT NULL')).toBe(0);
	});

	it('cannot finish a password sign-in', async () => {
		const { db, session } = await account();
		const late = claimedBefore(db, /INSERT INTO sessions/);
		await expect(
			login(event(late, session, { email: EMAIL, password: OLD }))
		).rejects.toMatchObject({ status: 401 });
		expect(await count(db, 'sessions')).toBe(0);
	});

	it('cannot merge another account in', async () => {
		const { db, session } = await account();
		await db
			.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)')
			.bind('spare', 'spare@example.com', await hashPassword(OLD))
			.run();
		// The claim lands after every check, just before the merge is written.
		const late = new Proxy(db, {
			get(target, key) {
				const value = Reflect.get(target, key);
				if (key !== 'batch') {
					return typeof value === 'function' ? value.bind(target) : value;
				}
				return async (statements: never[]) => {
					await claimByEmail(db, 'first', EMAIL);
					return target.batch(statements);
				};
			}
		});
		await expect(
			merge(event(late, session, { email: 'spare@example.com', password: OLD }))
		).rejects.toThrow();
		expect(await count(db, 'users')).toBe(2);
		expect(await count(db, 'user_login_aliases')).toBe(0);
		expect(await count(db, "users WHERE id = 'first' AND password_hash IS NOT NULL")).toBe(0);
	});

	it('cannot link a provider', async () => {
		const { db, session } = await account();
		await reconcileOAuthAccount({
			db: claimedBefore(db, /INSERT INTO oauth_accounts/),
			provider: 'discord',
			providerAccountId: '999',
			legacyUserId: 'discord_999',
			linkingUserId: 'first',
			linkingSessionToken: session,
			createUser: async () => {},
			updateUser: async () => {}
		});
		expect(await count(db, 'oauth_accounts')).toBe(0);
	});

	it('gets no session from a provider sign-in that read the account first', async () => {
		const { db } = await account();
		await claimByEmail(db, 'first', EMAIL);
		const response = await finalizeOAuthLogin({
			db,
			platform: { env: { DB: db } } as never,
			url: new URL('http://localhost/'),
			userId: 'first',
			login: { provider: 'discord', providerAccountId: '999' }
		});
		expect(response.headers.get('Set-Cookie')).toBeNull();
		expect(await count(db, 'sessions')).toBe(0);
	});

	it('cannot merge the claimed account into a second one', async () => {
		const { db } = await account();
		await db.prepare("INSERT INTO users (id, email) VALUES ('other', 'b@example.com')").run();
		const other = createSessionUser({ id: 'other', email: 'b@example.com' });
		const session = await createAuthSession(db, justSignedIn(other));
		const late = new Proxy(db, {
			get(target, key) {
				const value = Reflect.get(target, key);
				if (key !== 'batch') {
					return typeof value === 'function' ? value.bind(target) : value;
				}
				return async (statements: never[]) => {
					await claimByEmail(db, 'first', EMAIL);
					return target.batch(statements);
				};
			}
		});
		const request = event(late, session, { email: EMAIL, password: OLD }) as {
			locals: unknown;
		};
		request.locals = { user: other };
		await expect(merge(request as never)).rejects.toThrow();
		expect(await count(db, "users WHERE id = 'first'")).toBe(1);
	});

	it('gets no session from a sign-up', async () => {
		const db = createSqliteD1();
		const late = new Proxy(db, {
			get(target, key) {
				const value = Reflect.get(target, key);
				if (key !== 'prepare') {
					return typeof value === 'function' ? value.bind(target) : value;
				}
				return (sql: string) => {
					const statement = target.prepare(sql);
					if (!sql.includes('INSERT INTO sessions')) return statement;
					return {
						bind: (...args: unknown[]) => ({
							run: async () => {
								await db.prepare('UPDATE users SET password_hash = NULL').run();
								return statement.bind(...args).run();
							}
						})
					};
				};
			}
		});
		await expect(
			signup(
				event(late, '', {
					name: 'A',
					email: EMAIL,
					password: OLD,
					confirmPassword: OLD
				})
			)
		).rejects.toMatchObject({ status: 409 });
		expect(await count(db, 'sessions')).toBe(0);
	});

	it('gets no replacement for a session the claim ended', async () => {
		const { db, session } = await account();
		await claimByEmail(db, 'first', EMAIL);
		const response = await finalizeOAuthLogin({
			db,
			platform: { env: { DB: db } } as never,
			url: new URL('http://localhost/'),
			userId: 'first',
			currentSessionToken: session,
			linkedProvider: 'github'
		});
		expect(response.headers.get('Set-Cookie')).toBeNull();
		expect(await count(db, 'sessions')).toBe(0);
	});
});
