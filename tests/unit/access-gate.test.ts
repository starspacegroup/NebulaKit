import { beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { D1Database } from '@cloudflare/workers-types';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import {
	canSignIn,
	canSignUp,
	parseAllowlist,
	parseAllowSignups,
	type AccessGateConfig
} from '../../src/lib/access/access-gate';
import {
	assertSignInAllowed,
	assertSignupAllowed,
	loadAccessConfig,
	redirectUnlessSignInAllowed,
	redirectUnlessSignupAllowed,
	saveAccessConfig
} from '../../src/lib/server/access-gate';
import { GET, PUT } from '../../src/routes/api/admin/settings/access/+server';
import { AUDIT_RULES } from '../../src/lib/server/audit';

const emailArb = fc.emailAddress();
const configArb = fc.record({
	allowSignups: fc.boolean(),
	loginAllowlist: fc.array(
		emailArb.map((e) => e.toLowerCase()),
		{ maxLength: 6 }
	)
});

describe('access gate core (properties)', () => {
	it('the owner always passes both gates', () => {
		fc.assert(
			fc.property(configArb, emailArb, (config, email) => {
				expect(canSignUp(config, { email, isOwner: true })).toBe(true);
				expect(canSignIn(config, { email, isOwner: true })).toBe(true);
			})
		);
	});

	it('an open default admits everyone', () => {
		fc.assert(
			fc.property(emailArb, (email) => {
				const open: AccessGateConfig = { allowSignups: true, loginAllowlist: [] };
				expect(canSignUp(open, { email, isOwner: false })).toBe(true);
				expect(canSignIn(open, { email, isOwner: false })).toBe(true);
			})
		);
	});

	it('closed signups refuse every non-owner', () => {
		fc.assert(
			fc.property(emailArb, (email) => {
				expect(
					canSignUp({ allowSignups: false, loginAllowlist: [] }, { email, isOwner: false })
				).toBe(false);
			})
		);
	});

	it('a non-empty allowlist admits exactly its members, case-insensitively', () => {
		fc.assert(
			fc.property(configArb, emailArb, (config, email) => {
				fc.pre(config.loginAllowlist.length > 0);
				const member = config.loginAllowlist.includes(email.toLowerCase());
				expect(canSignIn(config, { email: ` ${email.toUpperCase()} `, isOwner: false })).toBe(
					member
				);
			})
		);
	});

	it('parseAllowlist is idempotent, lowercase and blank-free', () => {
		fc.assert(
			fc.property(fc.string(), (raw) => {
				const once = parseAllowlist(raw);
				expect(parseAllowlist(once.join(','))).toEqual(once);
				for (const e of once) expect(e).toBe(e.trim().toLowerCase());
				expect(once).not.toContain('');
			})
		);
	});

	it('only an explicit no closes signups', () => {
		expect(parseAllowSignups(undefined)).toBe(true);
		expect(parseAllowSignups('')).toBe(true);
		expect(parseAllowSignups('true')).toBe(true);
		for (const v of ['false', ' FALSE ', '0', 'no', 'off'])
			expect(parseAllowSignups(v)).toBe(false);
		expect(parseAllowlist(undefined)).toEqual([]);
	});
});

let db: D1Database;
beforeEach(() => {
	db = createSqliteD1();
});
const plat = (env: object = {}) => ({ env: { DB: db, ...env } }) as never;

describe('access gate server', () => {
	it('is open when nothing is configured, and with no platform at all', async () => {
		expect(await loadAccessConfig(plat())).toEqual({ allowSignups: true, loginAllowlist: [] });
		expect(await loadAccessConfig(undefined)).toEqual({ allowSignups: true, loginAllowlist: [] });
		await assertSignupAllowed(plat(), { email: 'a@b.co', isOwner: false });
		await assertSignInAllowed(plat(), { email: 'a@b.co', isOwner: false });
	});

	it('stored settings apply and environment values win', async () => {
		await saveAccessConfig(db, { allowSignups: false, loginAllowlist: 'A@b.co\nc@d.co' });
		expect(await loadAccessConfig(plat())).toEqual({
			allowSignups: false,
			loginAllowlist: ['a@b.co', 'c@d.co']
		});
		expect(
			await loadAccessConfig(plat({ ALLOW_SIGNUPS: 'true', LOGIN_ALLOWLIST: 'z@z.co' }))
		).toEqual({
			allowSignups: true,
			loginAllowlist: ['z@z.co']
		});
		await expect(
			assertSignupAllowed(plat(), { email: 'x@y.co', isOwner: false })
		).rejects.toMatchObject({ status: 403 });
		await expect(
			assertSignInAllowed(plat(), { email: 'x@y.co', isOwner: false })
		).rejects.toMatchObject({ status: 403 });
		await assertSignInAllowed(plat(), { email: 'a@b.co', isOwner: false });
		await assertSignupAllowed(plat(), { email: 'x@y.co', isOwner: true });
	});

	it('the OAuth variants redirect to the sign-in page', async () => {
		await saveAccessConfig(db, { allowSignups: false, loginAllowlist: 'a@b.co' });
		await expect(
			redirectUnlessSignupAllowed(plat(), { email: 'x@y.co', isOwner: false })
		).rejects.toMatchObject({
			status: 302,
			location: '/auth/login?error=signups_closed'
		});
		await expect(
			redirectUnlessSignInAllowed(plat(), { email: 'x@y.co', isOwner: false })
		).rejects.toMatchObject({
			status: 302,
			location: '/auth/login?error=login_restricted'
		});
		await redirectUnlessSignInAllowed(plat(), { email: 'a@b.co', isOwner: false });
		await redirectUnlessSignupAllowed(plat(), { email: 'x@y.co', isOwner: true });
	});
});

describe('/api/admin/settings/access', () => {
	const call = (
		fn: typeof PUT,
		o: { user?: object | null; body?: unknown; env?: object; raw?: string } = {}
	) =>
		fn({
			locals: { user: o.user === undefined ? { id: 'o', isOwner: true } : o.user },
			platform: o.env === undefined ? plat() : (o.env as never),
			request: new Request('http://x/', { method: 'PUT', body: o.raw ?? JSON.stringify(o.body) })
		} as never);

	it('is owner-only to write, admin to read', async () => {
		await expect(
			call(PUT, { user: { id: 'a', isAdmin: true }, body: { allowSignups: true } })
		).rejects.toMatchObject({ status: 403 });
		await expect(call(PUT, { user: null, body: {} })).rejects.toMatchObject({ status: 401 });
		await expect(call(GET as never, { user: { id: 'n' } })).rejects.toMatchObject({ status: 403 });
		const res = await call(GET as never, { user: { id: 'a', isAdmin: true } });
		expect(await res.json()).toEqual({ allowSignups: true, loginAllowlist: [] });
	});

	it('validates and saves', async () => {
		await expect(call(PUT, { raw: 'nope' })).rejects.toMatchObject({ status: 400 });
		await expect(call(PUT, { body: { allowSignups: 'yes' } })).rejects.toMatchObject({
			status: 400
		});
		await expect(
			call(PUT, { body: { allowSignups: true, loginAllowlist: 5 } })
		).rejects.toMatchObject({ status: 400 });
		await expect(
			call(PUT, { body: { allowSignups: true }, env: { env: {} } })
		).rejects.toMatchObject({ status: 503 });
		await expect(
			call(PUT, { body: { allowSignups: true }, env: plat({ ALLOW_SIGNUPS: 'true' }) })
		).rejects.toMatchObject({ status: 409 });
		const res = await call(PUT, { body: { allowSignups: false, loginAllowlist: 'a@b.co' } });
		expect(await res.json()).toMatchObject({
			success: true,
			allowSignups: false,
			loginAllowlist: ['a@b.co']
		});
		expect(await loadAccessConfig(plat())).toMatchObject({ allowSignups: false });
	});

	it('is audited without the allowlist', () => {
		expect(AUDIT_RULES['PUT /api/admin/settings/access'].body).toEqual(['allowSignups']);
	});
});
