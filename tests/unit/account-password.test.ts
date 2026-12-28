import type { D1Database } from '@cloudflare/workers-types';
import { webcrypto } from 'node:crypto';
import fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as merge } from '../../src/routes/api/auth/merge/+server';
import { POST } from '../../src/routes/api/auth/password/+server';
import { MAX_ATTEMPTS } from '../../src/lib/server/login-throttle';
import { FRESH_SIGN_IN_SECONDS, mayChangePassword } from '../../src/lib/server/password-change';
import { hashSessionToken } from '../../src/lib/utils/db';
import { hashPassword, verifyPassword } from '../../src/lib/utils/passwords';
import { createSqliteD1 } from '../helpers/sqlite-d1';

const OLD = 'OldPassword123!';
const NEW = 'NewPassword456!';

beforeEach(() => {
	vi.stubGlobal('crypto', webcrypto as Crypto);
});

function kv() {
	const store = new Map<string, string>();
	return {
		get: async (key: string) => store.get(key) ?? null,
		put: async (key: string, value: string) => void store.set(key, value),
		delete: async (key: string) => void store.delete(key)
	};
}

async function account(
	options: { password?: string; ageSeconds?: number | null; impersonatorId?: string } = {}
) {
	const db = createSqliteD1();
	const hash = options.password ? await hashPassword(options.password) : null;
	await db
		.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)')
		.bind('u1', 'u1@example.com', hash)
		.run();
	const age = options.ageSeconds === undefined ? 0 : options.ageSeconds;
	const data = {
		id: 'u1',
		email: 'u1@example.com',
		signedInAt: age === null ? undefined : Math.floor(Date.now() / 1000) - age,
		impersonatorId: options.impersonatorId
	};
	for (const token of ['mine', 'other']) {
		await db
			.prepare(
				`INSERT INTO sessions (id, user_id, expires_at, data)
				 VALUES (?, 'u1', datetime('now', '+1 day'), ?)`
			)
			.bind(await hashSessionToken(token), JSON.stringify(data))
			.run();
	}
	return { db, env: { DB: db, KV: kv() } };
}

function call(
	handler: typeof POST | typeof merge,
	env: object,
	body: object,
	user: object = { id: 'u1', email: 'u1@example.com' }
) {
	return handler({
		cookies: { get: () => 'mine' },
		locals: { user },
		platform: { env },
		request: new Request('http://localhost/api/auth', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	} as never);
}

const change = (env: object, currentPassword?: string, user?: object) =>
	call(POST, env, { currentPassword, password: NEW, confirmPassword: NEW }, user);

async function stored(db: D1Database) {
	const row = await db
		.prepare("SELECT password_hash FROM users WHERE id = 'u1'")
		.first<{ password_hash: string | null }>();
	return row?.password_hash ?? null;
}

async function sessionCount(db: D1Database) {
	const row = await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
	return Number(row?.n);
}

describe('POST /api/auth/password', () => {
	it('needs the current password, and keeps the old one without it', async () => {
		const { db, env } = await account({ password: OLD });
		for (const wrong of [undefined, '', 'WrongPassword1!']) {
			await expect(change(env, wrong)).rejects.toMatchObject({ status: 403 });
		}
		expect(await verifyPassword(OLD, (await stored(db))!)).toBe(true);
	});

	it('changes the password and ends the other sessions', async () => {
		const { db, env } = await account({ password: OLD, ageSeconds: 5000 });
		expect((await change(env, OLD)).status).toBe(200);
		expect(await verifyPassword(NEW, (await stored(db))!)).toBe(true);
		expect(await sessionCount(db)).toBe(1);
	});

	it('stops guessing', async () => {
		const { env } = await account({ password: OLD });
		for (let i = 0; i < MAX_ATTEMPTS; i++) {
			await expect(change(env, 'WrongPassword1!')).rejects.toMatchObject({ status: 403 });
		}
		await expect(change(env, OLD)).rejects.toMatchObject({ status: 429 });
	});

	it('lets a provider-only account set a first password only after a recent sign-in', async () => {
		const stale = await account({ ageSeconds: FRESH_SIGN_IN_SECONDS + 60 });
		await expect(change(stale.env)).rejects.toMatchObject({ status: 403 });
		expect(await stored(stale.db)).toBeNull();

		const fresh = await account({ ageSeconds: 30 });
		expect((await change(fresh.env)).status).toBe(200);
		expect(await stored(fresh.db)).not.toBeNull();
	});

	it('treats a session with no sign-in time as old, however new its row is', async () => {
		const { env } = await account({ ageSeconds: null });
		await expect(change(env)).rejects.toMatchObject({ status: 403 });
		await expect(call(merge, env, { email: 'x@example.com', password: OLD })).rejects.toMatchObject(
			{ status: 403 }
		);
	});

	it('refuses an impersonation session even if the request does not say so', async () => {
		const { env } = await account({ password: OLD, impersonatorId: 'boss' });
		await expect(change(env, OLD)).rejects.toMatchObject({ status: 403 });
	});

	it('answers 404 for a session with no account', async () => {
		const { env } = await account();
		await expect(change(env, OLD, { id: 'gone', email: 'g@example.com' })).rejects.toMatchObject({
			status: 404
		});
	});

	it('property: a change is allowed only with proof', async () => {
		const hash = await hashPassword(OLD);
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.boolean(),
				fc.constantFrom('', OLD, 'nope'),
				fc.option(fc.integer({ min: -5, max: 5000 })),
				async (impersonating, hasPassword, currentPassword, sessionAgeSeconds) => {
					const result = await mayChangePassword({
						impersonating,
						passwordHash: hasPassword ? hash : null,
						currentPassword,
						sessionAgeSeconds
					});
					const proven = hasPassword
						? currentPassword === OLD
						: sessionAgeSeconds !== null &&
							sessionAgeSeconds >= 0 &&
							sessionAgeSeconds <= FRESH_SIGN_IN_SECONDS;
					expect(result === 'ok').toBe(!impersonating && proven);
				}
			),
			{ numRuns: 40 }
		);
	});
});

describe('POST /api/auth/merge', () => {
	it('stops guessing at another account password', async () => {
		const { env } = await account();
		for (let i = 0; i < MAX_ATTEMPTS; i++) {
			await expect(
				call(merge, env, { email: 'x@example.com', password: 'guess' })
			).rejects.toMatchObject({ status: 401 });
		}
		await expect(
			call(merge, env, { email: 'x@example.com', password: 'guess' })
		).rejects.toMatchObject({ status: 429 });
	});
});
