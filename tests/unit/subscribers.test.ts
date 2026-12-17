import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import {
	TOKEN,
	byToken,
	countSubscribers,
	listSubscribers,
	newToken,
	setSubscribersEnabled,
	subscribe,
	subscribersEnabled,
	unsubscribe,
	unsubscribeUrl,
	validateSignup
} from '../../src/lib/server/subscribers';
import { sendSubscriberNotice } from '../../src/lib/server/subscriber-emails';
import { POST } from '../../src/routes/api/subscribe/+server';
import { GET as adminList } from '../../src/routes/api/subscribers/+server';
import * as unsub from '../../src/routes/unsubscribe/[token]/+page.server';
import * as adminPage from '../../src/routes/admin/subscribers/+page.server';
import { SUBSCRIBE_LIMITS } from '../../src/lib/server/request-limit';

const owner = { id: 'o', isOwner: true, isAdmin: true, login: 'o' };
const contactAdmin = { id: 'a', isAdmin: true, login: 'a', permissions: ['contact'] };
const nobody = { id: 'n', login: 'n' };

const post = (db: unknown, body: unknown, extra: Record<string, unknown> = {}, ip = '1.1.1.1') =>
	POST({
		request: new Request('https://x.test/api/subscribe', {
			method: 'POST',
			headers: { 'cf-connecting-ip': ip },
			body: typeof body === 'string' ? body : JSON.stringify(body)
		}),
		platform: { env: { DB: db, ...extra } }
	} as never);

async function enabledDb() {
	const db = createSqliteD1();
	await setSubscribersEnabled(db, true);
	return db;
}

describe('validateSignup', () => {
	it('normalises and rejects', () => {
		expect(validateSignup({ email: ' A@B.Co ', name: ' Ann ', source: '/blog' })).toEqual({
			ok: true,
			value: { email: 'a@b.co', name: 'Ann', source: '/blog' }
		});
		expect(validateSignup({})).toMatchObject({ ok: false });
		expect(validateSignup({ email: 'nope' })).toMatchObject({ ok: false });
		expect(validateSignup({ email: `${'a'.repeat(250)}@b.co` })).toMatchObject({ ok: false });
	});
	it('keeps only a site path as source', () => {
		const src = (source: unknown) =>
			(validateSignup({ email: 'a@b.co', source }) as { value: { source: string | null } }).value
				.source;
		expect(src('https://evil.test/x')).toBeNull();
		expect(src('//evil.test')).toBeNull();
		expect(src('/ok')).toBe('/ok');
	});
	it('property: a valid address always lowercases and round-trips', () => {
		fc.assert(
			fc.property(fc.emailAddress(), (email) => {
				const r = validateSignup({ email });
				return !r.ok || r.value.email === email.trim().toLowerCase();
			})
		);
	});
});

describe('store', () => {
	it('subscribes once, resubscribes, and unsubscribes by secret token', async () => {
		const db = createSqliteD1();
		expect(await subscribersEnabled(db)).toBe(false);
		const a = { email: 'a@b.co', name: null, source: '/x' };
		expect(await subscribe(db, a)).toEqual({ added: true });
		expect(await subscribe(db, { ...a, name: 'Ann' })).toEqual({ added: false });
		const [row] = await listSubscribers(db, { withToken: true });
		expect(row.name).toBe('Ann');
		expect(TOKEN.test(row.token!)).toBe(true);
		expect(await listSubscribers(db)).toEqual([
			expect.not.objectContaining({ token: expect.anything() })
		]);

		expect(await unsubscribe(db, row.token!)).toBe(true);
		expect((await byToken(db, row.token!))?.unsubscribedAt).toBeTruthy();
		expect(await countSubscribers(db)).toEqual({ total: 1, active: 0 });
		await subscribe(db, a);
		expect(await countSubscribers(db)).toEqual({ total: 1, active: 1 });

		expect(await unsubscribe(db, 'short')).toBe(false);
		expect(await unsubscribe(db, newToken())).toBe(false);
		expect(await byToken(db, 'short')).toBeNull();
		expect(unsubscribeUrl('https://x.test/', 'T')).toBe('https://x.test/unsubscribe/T');
	});
	it('property: tokens are 32 URL-safe characters', () => {
		fc.assert(fc.property(fc.constant(0), () => TOKEN.test(newToken())));
	});
});

describe('POST /api/subscribe', () => {
	it('is off until switched on, then stores and answers the same for a repeat', async () => {
		const db = createSqliteD1();
		await expect(post(db, { email: 'a@b.co' })).rejects.toMatchObject({ status: 404 });
		await setSubscribersEnabled(db, true);
		expect((await (await post(db, { email: 'a@b.co' })).json()) as object).toEqual({ ok: true });
		expect((await (await post(db, { email: 'A@b.co' })).json()) as object).toEqual({ ok: true });
		expect((await countSubscribers(db)).total).toBe(1);
	});
	it('ignores honeypot fills, bad input and a missing database', async () => {
		const db = await enabledDb();
		expect(await (await post(db, { email: 'a@b.co', website: 'x' })).json()).toEqual({ ok: true });
		expect((await countSubscribers(db)).total).toBe(0);
		await expect(post(db, { email: 'nope' })).rejects.toMatchObject({ status: 400 });
		await expect(post(db, 'not json')).rejects.toMatchObject({ status: 400 });
		await expect(post(undefined, {})).rejects.toMatchObject({ status: 503 });
	});
	it('rate limits one address and tells it when to retry', async () => {
		const db = await enabledDb();
		for (let i = 0; i < SUBSCRIBE_LIMITS[0].max; i++) {
			expect((await post(db, { email: `u${i}@b.co` }, {}, '9.9.9.9')).status).toBe(200);
		}
		const refused = await post(db, { email: 'late@b.co' }, {}, '9.9.9.9');
		expect(refused.status).toBe(429);
		expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
		expect((await post(db, { email: 'other@b.co' }, {}, '8.8.8.8')).status).toBe(200);
	});
	it('emails the owner once per new address, only when a recipient is set', async () => {
		const db = await enabledDb();
		const waitUntil = vi.fn();
		const fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response('{}', { status: 200 }));
		const platform = { env: { DB: db, CONTACT_NOTIFY_EMAIL: 'me@x.test' }, context: { waitUntil } };
		const call = (email: string) =>
			POST({
				request: new Request('https://x.test/api/subscribe', {
					method: 'POST',
					body: JSON.stringify({ email, name: 'N\nX', source: '/p' })
				}),
				platform
			} as never);
		await call('a@b.co');
		await call('a@b.co');
		expect(waitUntil).toHaveBeenCalledTimes(1);
		fetchSpy.mockRestore();
		expect(
			await sendSubscriberNotice(undefined, { email: 'a@b.co', name: null, source: null })
		).toMatchObject({ ok: false });
		expect(
			await sendSubscriberNotice({ env: {} } as never, {
				email: 'a@b.co',
				name: null,
				source: null
			})
		).toEqual({ ok: false, reason: 'no-recipient' });
	});
});

describe('admin list and CSV', () => {
	async function seeded() {
		const db = await enabledDb();
		await subscribe(db, { email: 'ann@example.com', name: 'Ann Lee', source: '/b' });
		return db;
	}
	const ev = (db: unknown, user: unknown, query = '', cookie = '') =>
		({
			locals: { user },
			platform: { env: { DB: db } },
			url: new URL(`https://x.test/api/subscribers${query}`),
			cookies: { get: () => cookie || undefined }
		}) as never;

	it('masks PII and refuses the CSV until the owner reveals', async () => {
		const db = await seeded();
		await expect(adminList(ev(db, nobody))).rejects.toMatchObject({ status: 403 });
		const masked = (await (await adminList(ev(db, contactAdmin))).json()) as {
			values: { email: string }[];
			total: number;
		};
		expect(masked.values[0].email).not.toContain('ann@example.com');
		expect(masked.total).toBe(1);
		await expect(adminList(ev(db, contactAdmin, '?format=csv'))).rejects.toMatchObject({
			status: 403
		});
		await expect(adminList(ev(db, owner, '?format=csv'))).rejects.toMatchObject({ status: 403 });
		await expect(
			adminList({ ...(ev(db, owner) as object), platform: {} } as never)
		).rejects.toMatchObject({ status: 500 });
	});
	it('exports raw rows with unsubscribe links once PII reveal is on', async () => {
		const db = await seeded();
		const res = await adminList(ev(db, owner, '?format=csv', '1'));
		const text = await res.text();
		expect(text).toContain('created_at,email,name,source,unsubscribed_at,unsubscribe_url');
		expect(text).toContain('ann@example.com');
		expect(text).toMatch(/https:\/\/x\.test\/unsubscribe\/[A-Za-z0-9_-]{32}/);
		expect(res.headers.get('cache-control')).toBe('no-store');
	});
});

describe('unsubscribe page and admin page', () => {
	it('asks first, leaves on the button, never shows the address', async () => {
		const db = createSqliteD1();
		await subscribe(db, { email: 'ann@example.com', name: null, source: null });
		const [{ token }] = await listSubscribers(db, { withToken: true });
		const setHeaders = vi.fn();
		const base = { platform: { env: { DB: db } }, params: { token }, setHeaders } as never;
		const data = (await unsub.load(base)) as { email: string; left: boolean };
		expect(data.left).toBe(false);
		expect(data.email).not.toContain('ann@example.com');
		expect(setHeaders).toHaveBeenCalledWith(
			expect.objectContaining({ 'X-Robots-Tag': 'noindex, nofollow' })
		);
		expect(await unsub.actions.default(base)).toEqual({ done: true });
		expect(((await unsub.load(base)) as { left: boolean }).left).toBe(true);
		await expect(
			unsub.load({ ...(base as object), params: { token: 'x' } } as never)
		).rejects.toMatchObject({ status: 404 });
		await expect(
			unsub.load({ params: { token }, platform: {}, setHeaders } as never)
		).rejects.toMatchObject({ status: 503 });
		expect(
			await unsub.actions.default({
				params: { token: 'x' },
				platform: { env: { DB: db } }
			} as never)
		).toMatchObject({ status: 404 });
		expect(await unsub.actions.default({ params: { token }, platform: {} } as never)).toMatchObject(
			{ status: 503 }
		);
	});
	it('the admin page lists masked rows and only the owner toggles', async () => {
		const db = createSqliteD1();
		await subscribe(db, { email: 'ann@example.com', name: 'Ann', source: null });
		const ev = (user: unknown, form: Record<string, string> = {}, cookie?: string) => {
			const body = new FormData();
			for (const [k, v] of Object.entries(form)) body.set(k, v);
			return {
				locals: { user },
				platform: { env: { DB: db } },
				url: new URL('https://x.test/admin/subscribers'),
				cookies: { get: () => cookie },
				request: new Request('https://x.test/', { method: 'POST', body })
			} as never;
		};
		const page = (await adminPage.load(ev(contactAdmin))) as {
			subscribers: { email: string; name: string }[];
			canToggle: boolean;
			enabled: boolean;
		};
		expect(page.subscribers[0].email).not.toContain('ann@example.com');
		expect(page.canToggle).toBe(false);
		expect(page.enabled).toBe(false);
		const shown = (await adminPage.load(ev(owner, {}, '1'))) as {
			subscribers: { email: string }[];
			revealed: boolean;
		};
		expect(shown.subscribers[0].email).toBe('ann@example.com');
		await expect(
			adminPage.actions.toggle(ev(contactAdmin, { enabled: '1' }))
		).rejects.toMatchObject({ status: 403 });
		expect(await adminPage.actions.toggle(ev(owner, { enabled: '1' }))).toMatchObject({
			message: expect.stringContaining('on')
		});
		expect(await subscribersEnabled(db)).toBe(true);
		expect(await adminPage.actions.toggle(ev(owner, { enabled: '0' }))).toMatchObject({
			message: expect.stringContaining('off')
		});
		await expect(
			adminPage.load({ ...(ev(owner) as object), platform: {} } as never)
		).rejects.toMatchObject({ status: 500 });
		await expect(
			adminPage.actions.toggle({ ...(ev(owner) as object), platform: {} } as never)
		).rejects.toMatchObject({ status: 500 });
	});
});
