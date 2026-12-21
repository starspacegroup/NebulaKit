import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { logoutTarget, requiresLogin } from '$lib/utils/logout-target';
import { GET, POST } from '../../src/routes/api/auth/logout/+server';

describe('logoutTarget', () => {
	it('stays on a public page', () => {
		expect(logoutTarget('/shop')).toBe('/shop');
		expect(logoutTarget('/blog/hello?x=1#top')).toBe('/blog/hello?x=1#top');
		expect(logoutTarget('/')).toBe('/');
	});
	it('goes to the login page, carrying the page, from one that needs a sign-in', () => {
		expect(logoutTarget('/admin/products?page=2')).toBe(
			'/auth/login?next=' + encodeURIComponent('/admin/products?page=2')
		);
		expect(logoutTarget('/profile')).toBe('/auth/login?next=%2Fprofile');
		expect(logoutTarget('/wishlists/abc')).toBe('/auth/login?next=%2Fwishlists%2Fabc');
	});
	it('falls back to the login page when there is no usable next', () => {
		for (const v of [
			null,
			undefined,
			'',
			'https://evil.example',
			'//evil.example',
			'/\\evil',
			'/a\nb',
			'x'
		]) {
			expect(logoutTarget(v as string | null)).toBe('/auth/login');
		}
	});
	it('never loops through auth or API routes', () => {
		expect(logoutTarget('/auth/login')).toBe('/auth/login');
		expect(logoutTarget('/auth/login?next=%2Fshop')).toBe('/auth/login?next=%2Fshop');
		expect(logoutTarget('/auth/signup')).toBe('/auth/login');
		expect(logoutTarget('/api/auth/logout')).toBe('/auth/login');
	});
	it('matches whole path segments only', () => {
		expect(requiresLogin('/administrator')).toBe(false);
		expect(requiresLogin('/admin')).toBe(true);
		expect(requiresLogin('/admin/x')).toBe(true);
		expect(requiresLogin('/profile?tab=1')).toBe(true);
	});
	it('property: the target is always a path on this site, whatever next says', () => {
		fc.assert(
			fc.property(fc.string(), (value) => {
				const t = logoutTarget(value);
				return (
					t.startsWith('/') &&
					!t.startsWith('//') &&
					!t.includes('\\') &&
					!/[\u0000-\u001f]/.test(t)
				);
			})
		);
		fc.assert(fc.property(fc.webUrl(), (url) => logoutTarget(url) === '/auth/login'));
	});
});

describe('/api/auth/logout redirects', () => {
	const cookies = { get: () => undefined, delete: () => {} };
	const call = async (fn: typeof POST | typeof GET, extra: object) => {
		try {
			await (fn as (e: unknown) => Promise<unknown>)({ cookies, platform: undefined, ...extra });
		} catch (e) {
			return e as { status: number; location: string };
		}
		throw new Error('no redirect');
	};
	it('POST returns to the page the form came from', async () => {
		const form = new FormData();
		form.set('next', '/shop/mug');
		const r = await call(POST, {
			request: new Request('https://x.test/api/auth/logout', { method: 'POST', body: form })
		});
		expect([r.status, r.location]).toEqual([302, '/shop/mug']);
	});
	it('POST without a body still goes to the login page', async () => {
		const r = await call(POST, {
			request: new Request('https://x.test/api/auth/logout', { method: 'POST' })
		});
		expect(r.location).toBe('/auth/login');
	});
	it('GET reads ?next=', async () => {
		const r = await call(GET, { url: new URL('https://x.test/api/auth/logout?next=/profile') });
		expect(r.location).toBe('/auth/login?next=%2Fprofile');
	});
});
