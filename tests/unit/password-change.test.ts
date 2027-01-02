/**
 * Changing a password: it takes the current one, and it signs out every other device.
 * Runs against the real migrations (tests/helpers/sqlite-d1.ts).
 */
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { POST } from '../../src/routes/api/auth/password/+server';
import { createAuthSession, getAuthSession } from '../../src/lib/utils/db';
import { hashPassword, verifyPassword } from '../../src/lib/utils/passwords';
import { createSessionUser } from '../../src/lib/utils/session';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import '../helpers/server-response';

const OLD = 'OldPassword123!';
const NEW = 'NewPassword456!';

let oldHash: string;

beforeAll(async () => {
	oldHash = await hashPassword(OLD);
});

async function setup(passwordHash: string | null) {
	const db = createSqliteD1();
	for (const id of ['me', 'other']) {
		await db
			.prepare('INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)')
			.bind(id, `${id}@example.com`, id, passwordHash)
			.run();
	}
	const user = (id: string) =>
		createSessionUser({
			id,
			email: `${id}@example.com`,
			name: id,
			github_login: null,
			github_avatar_url: null,
			is_admin: 0,
			isOwner: false
		});
	const here = await createAuthSession(db, user('me'));
	const elsewhere = await createAuthSession(db, user('me'));
	const stranger = await createAuthSession(db, user('other'));
	const kv = new Map<string, string>();

	const change = (currentPassword?: unknown, impersonated = false) =>
		POST({
			locals: {
				user: {
					id: 'me',
					email: 'me@example.com',
					...(impersonated ? { impersonator: { id: 'other', login: 'other' } } : {})
				}
			},
			cookies: { get: () => here },
			platform: {
				env: {
					DB: db,
					KV: {
						get: async (k: string) => kv.get(k) ?? null,
						put: async (k: string, v: string) => void kv.set(k, v),
						delete: async (k: string) => void kv.delete(k)
					}
				}
			},
			request: new Request('http://localhost/api/auth/password', {
				method: 'POST',
				body: JSON.stringify({ currentPassword, password: NEW, confirmPassword: NEW })
			})
		} as never) as Promise<Response>;

	const stored = async () =>
		(await db
			.prepare('SELECT password_hash FROM users WHERE id = ?')
			.bind('me')
			.first<{ password_hash: string | null }>())!.password_hash;
	const alive = async () =>
		Promise.all([here, elsewhere, stranger].map(async (t) => !!(await getAuthSession(db, t))));

	return { change, stored, alive };
}

describe('POST /api/auth/password', () => {
	it('changes the password and signs out only this account’s other devices', async () => {
		const { change, stored, alive } = await setup(oldHash);

		expect((await change(OLD)).status).toBe(200);

		expect(await verifyPassword(NEW, (await stored())!)).toBe(true);
		expect(await alive()).toEqual([true, false, true]);
	});

	it('changes nothing unless the current password is right', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.option(fc.string(), { nil: undefined }).filter((guess) => guess !== OLD),
				async (guess) => {
					const { change, stored, alive } = await setup(oldHash);

					await expect(change(guess)).rejects.toMatchObject({ status: guess ? 403 : 400 });

					expect(await stored()).toBe(oldHash);
					expect(await alive()).toEqual([true, true, true]);
				}
			),
			{ numRuns: 8 }
		);
	});

	it('stops the guessing after repeated wrong passwords, even for the right one', async () => {
		const { change, stored } = await setup(oldHash);
		for (let i = 0; i < 8; i++) {
			await expect(change('wrong-guess')).rejects.toMatchObject({ status: 403 });
		}

		await expect(change(OLD)).rejects.toMatchObject({ status: 429 });
		expect(await stored()).toBe(oldHash);
	});

	it('sets a first password without one to check, and signs nobody out', async () => {
		const { change, stored, alive } = await setup(null);

		expect((await change()).status).toBe(200);

		expect(await verifyPassword(NEW, (await stored())!)).toBe(true);
		expect(await alive()).toEqual([true, true, true]);
	});

	it('refuses an admin who is acting as the account', async () => {
		const { change, stored } = await setup(null);

		await expect(change(undefined, true)).rejects.toMatchObject({ status: 403 });
		expect(await stored()).toBeNull();
	});
});
