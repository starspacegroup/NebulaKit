import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { SIGNUP_LIMITS } from '../../src/lib/server/request-limit';

const hashPassword = vi.fn(async () => 'hash');
vi.mock('../../src/lib/utils/passwords', async () => {
	const actual = await vi.importActual<typeof import('../../src/lib/utils/passwords')>(
		'../../src/lib/utils/passwords'
	);
	return { ...actual, hashPassword };
});
vi.mock('../../src/lib/utils/db', async () => {
	const actual =
		await vi.importActual<typeof import('../../src/lib/utils/db')>('../../src/lib/utils/db');
	return { ...actual, createAuthSession: vi.fn(async () => 'session') };
});
vi.mock('../../src/lib/public-sign-in', () => ({ publicSignInEnabled: () => true }));

function event(db: unknown, ip: string, email: string) {
	return {
		platform: { env: { DB: db } },
		request: new Request('http://localhost/api/auth/signup', {
			method: 'POST',
			headers: { 'cf-connecting-ip': ip },
			body: JSON.stringify({
				name: 'N',
				email,
				password: 'a-long-enough-password-1',
				confirmPassword: 'a-long-enough-password-1'
			})
		}),
		url: new URL('http://localhost/api/auth/signup')
	} as never;
}

describe('signup rate limit', () => {
	beforeEach(() => hashPassword.mockClear());

	it('refuses with 429 before hashing once the short window is spent', async () => {
		const { POST } = await import('../../src/routes/api/auth/signup/+server');
		const db = createSqliteD1();
		const max = SIGNUP_LIMITS[0].max;
		for (let i = 0; i < max; i++) {
			const res = await POST(event(db, '203.0.113.9', `u${i}@example.com`));
			expect(res.status).toBe(201);
		}
		expect(hashPassword).toHaveBeenCalledTimes(max);
		await expect(POST(event(db, '203.0.113.9', 'late@example.com'))).rejects.toMatchObject({
			status: 429
		});
		expect(hashPassword).toHaveBeenCalledTimes(max);
	});

	it('counts each address separately', async () => {
		const { POST } = await import('../../src/routes/api/auth/signup/+server');
		const db = createSqliteD1();
		for (let i = 0; i < SIGNUP_LIMITS[0].max; i++) {
			await POST(event(db, '198.51.100.1', `a${i}@example.com`));
		}
		const res = await POST(event(db, '198.51.100.2', 'other@example.com'));
		expect(res.status).toBe(201);
	});

	it('does not count a request that fails validation', async () => {
		const { POST } = await import('../../src/routes/api/auth/signup/+server');
		const db = createSqliteD1();
		const bad = {
			platform: { env: { DB: db } },
			request: new Request('http://localhost/api/auth/signup', {
				method: 'POST',
				headers: { 'cf-connecting-ip': '192.0.2.5' },
				body: JSON.stringify({ name: 'x' })
			}),
			url: new URL('http://localhost/api/auth/signup')
		} as never;
		await expect(POST(bad)).rejects.toMatchObject({ status: 400 });
		const row = await db.prepare('SELECT COUNT(*) AS n FROM request_limits').first<{ n: number }>();
		expect(row?.n).toBe(0);
	});
});
