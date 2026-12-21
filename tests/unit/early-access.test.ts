import { beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { D1Database } from '@cloudflare/workers-types';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { csvCell, validateEmail } from '../../src/lib/utils/early-access-validation';
import {
	addEmailSignup,
	countEarlyAccessSignups,
	listEarlyAccessSignups
} from '../../src/lib/services/early-access';
import { GET, POST } from '../../src/routes/api/early-access/+server';
import { load } from '../../src/routes/admin/early-access/+page.server';
import { gatedResponse, isReachableWhileGated } from '../../src/lib/server/site-mode';

let db: D1Database;
beforeEach(() => {
	db = createSqliteD1();
});

const OWNER = { id: 'o', isOwner: true };
const ADMIN = { id: 'a', isAdmin: true, permissions: ['contact'] };

function post(body: unknown, opts: { dbOff?: boolean; ip?: string } = {}) {
	return POST({
		request: new Request('http://x/api/early-access', {
			method: 'POST',
			body: typeof body === 'string' ? body : JSON.stringify(body),
			headers: {
				'cf-connecting-ip': opts.ip ?? '1.1.1.1',
				'user-agent': 'ua',
				referer: 'http://r/'
			}
		}),
		platform: { env: opts.dbOff ? {} : { DB: db } }
	} as never);
}

function get(query: string, user: object | null, reveal = false) {
	return GET({
		locals: { user },
		platform: { env: { DB: db } },
		url: new URL(`http://x/api/early-access?${query}`),
		cookies: { get: (n: string) => (n === 'pii_reveal' && reveal ? '1' : undefined) }
	} as never);
}

describe('validation (properties)', () => {
	it('accepts only normalized single-@ addresses', () => {
		fc.assert(
			fc.property(fc.emailAddress(), (e) => {
				const r = validateEmail(`  ${e.toUpperCase()} `);
				if (r.ok) expect(r.value).toBe(e.toUpperCase().toLowerCase());
			})
		);
		expect(validateEmail(undefined)).toMatchObject({ ok: false });
		expect(validateEmail('nope')).toMatchObject({ ok: false });
		expect(validateEmail(`${'a'.repeat(250)}@b.co`)).toMatchObject({ ok: false });
		expect(validateEmail(' A@B.co ')).toEqual({ ok: true, value: 'a@b.co' });
	});

	it('a CSV cell never starts a formula and always round-trips its quotes', () => {
		fc.assert(
			fc.property(fc.string(), (s) => {
				const cell = csvCell(s);
				expect(cell.startsWith('"')).toBe(true);
				expect(cell.endsWith('"')).toBe(true);
				expect(/^"[=+\-@\t\r]/.test(cell)).toBe(false);
				const inner = cell.slice(1, -1).replace(/""/g, '"');
				expect(inner === s || inner === `'${s}`).toBe(true);
			})
		);
		expect(csvCell(null)).toBe('""');
	});
});

describe('service', () => {
	it('is idempotent per address, case-insensitively', async () => {
		expect(await addEmailSignup(db, 'a@b.co', { referer: 'r', userAgent: 'u' })).toEqual({
			created: true
		});
		expect(await addEmailSignup(db, 'A@B.co')).toEqual({ created: false });
		expect(await countEarlyAccessSignups(db)).toBe(1);
		const rows = await listEarlyAccessSignups(db);
		expect(rows).toHaveLength(1);
		expect(rows[0].email).toBe('a@b.co');
		expect(await listEarlyAccessSignups(db, { limit: 1, offset: 5 })).toEqual([]);
	});
});

describe('POST /api/early-access', () => {
	it('stores, reports repeats, and creates no session', async () => {
		const first = await post({ email: 'New@Example.com' });
		// (happy-dom hides Set-Cookie, so check the database instead: no session, no user)
		expect((await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>())?.n).toBe(
			0
		);
		expect((await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>())?.n).toBe(0);
		expect(await first.json()).toEqual({ ok: true, already: false });
		expect(await (await post({ email: 'new@example.com' })).json()).toEqual({
			ok: true,
			already: true
		});
		expect(await countEarlyAccessSignups(db)).toBe(1);
	});
	it('drops honeypot fills silently', async () => {
		expect(await (await post({ email: 'bot@x.co', company: 'Acme' })).json()).toEqual({
			ok: true,
			already: false
		});
		expect(await countEarlyAccessSignups(db)).toBe(0);
	});
	it('rejects bad input, missing DB, and floods', async () => {
		await expect(post({ email: 'bad' })).rejects.toMatchObject({ status: 400 });
		await expect(post('not json')).rejects.toMatchObject({ status: 400 });
		await expect(post({ email: 'a@b.co' }, { dbOff: true })).rejects.toMatchObject({ status: 500 });
		for (let i = 0; i < 5; i++) await post({ email: `u${i}@b.co` }, { ip: '9.9.9.9' });
		await expect(post({ email: 'u9@b.co' }, { ip: '9.9.9.9' })).rejects.toMatchObject({
			status: 429
		});
	});
});

describe('GET /api/early-access', () => {
	beforeEach(async () => {
		await addEmailSignup(db, 'ada@example.com');
		await addEmailSignup(db, '=cmd@example.com');
	});
	it('needs the contact area', async () => {
		await expect(get('', null)).rejects.toMatchObject({ status: 401 });
		await expect(get('', { id: 'p', isAdmin: true, permissions: [] })).rejects.toMatchObject({
			status: 403
		});
	});
	it('masks addresses unless reveal is on, for the owner only', async () => {
		const masked = await (await get('', OWNER)).json();
		expect(JSON.stringify(masked)).not.toContain('ada@example.com');
		expect(masked.total).toBe(2);
		const shown = await (await get('page=1.9&limit=1', OWNER, true)).json();
		expect(shown.values).toHaveLength(1);
		expect(shown.totalPages).toBe(2);
		const adminView = await (await get('', ADMIN, true)).json();
		expect(JSON.stringify(adminView)).not.toContain('ada@');
	});
	it('the CSV follows the same reveal rule (no side door)', async () => {
		await expect(get('format=csv', OWNER, false)).rejects.toMatchObject({ status: 403 });
		await expect(get('format=csv', ADMIN, true)).rejects.toMatchObject({ status: 403 });
		const res = await get('format=csv', OWNER, true);
		expect(res.headers.get('cache-control')).toBe('no-store');
		const text = await res.text();
		expect(text).toContain('ada@example.com');
		expect(text).toContain(`"'=cmd@example.com"`);
	});
});

describe('admin page and gate', () => {
	it('lists masked rows and reports reveal state', async () => {
		await addEmailSignup(db, 'ada@example.com');
		const ev = (user: object, reveal: boolean, db_: unknown = db) =>
			({
				locals: { user },
				platform: { env: { DB: db_ ?? undefined } },
				url: new URL('http://x/admin/early-access?page=1'),
				cookies: { get: () => (reveal ? '1' : undefined) }
			}) as never;
		const masked = (await load(ev(OWNER, false))) as {
			signups: { email: string }[];
			revealed: boolean;
		};
		expect(masked.signups[0].email).not.toBe('ada@example.com');
		expect(masked.revealed).toBe(false);
		const shown = (await load(ev(OWNER, true))) as { signups: { email: string }[] };
		expect(shown.signups[0].email).toBe('ada@example.com');
		await expect(load(ev(OWNER, true, null))).rejects.toMatchObject({ status: 500 });
	});
	it('the holding page offers the form and the route passes the gate', async () => {
		expect(isReachableWhileGated('/api/early-access')).toBe(true);
		const html = await gatedResponse('GET').text();
		expect(html).toContain('/api/early-access');
		expect(html).toContain('name="company"');
	});
});
