import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { RequestEvent } from '@sveltejs/kit';
import {
	cacheHeadersFor,
	MAX_S_MAXAGE,
	parsePublicCacheSetting,
	PRIVATE_NO_STORE,
	publicPageCache,
	routeClassOf,
	ROUTE_CLASSES,
	type CachePolicy
} from '$lib/server/public-cache';
import { publicCacheHandler } from '../../src/hooks.server';

const html = {
	status: 200,
	contentType: 'text/html; charset=utf-8',
	hasSetCookie: false,
	hasCacheControl: false
};
const anon = { method: 'GET', routeId: '/', signedIn: false, hasAuthorization: false };
const ON: CachePolicy = parsePublicCacheSetting('home:60,content:120:600,shop:30,pages:45');

describe('parsePublicCacheSetting', () => {
	it('is off for nothing, blanks and junk', () => {
		for (const v of [
			undefined,
			null,
			'',
			' , ',
			'home',
			'home:x',
			'nope:60',
			'home:0',
			`home:${MAX_S_MAXAGE + 1}`
		]) {
			expect(parsePublicCacheSetting(v)).toEqual({});
		}
	});
	it('reads class:sMaxAge[:swr], defaulting swr to five times', () => {
		expect(parsePublicCacheSetting('home:60, content:120:600')).toEqual({
			home: { sMaxAge: 60, swr: 300 },
			content: { sMaxAge: 120, swr: 600 }
		});
	});
	it('ignores a bad swr by using the default', () => {
		expect(parsePublicCacheSetting('shop:10:abc').shop).toEqual({ sMaxAge: 10, swr: 50 });
	});
});

describe('routeClassOf', () => {
	it('maps public route ids and nothing else', () => {
		expect(routeClassOf('/')).toBe('home');
		expect(routeClassOf('/[contentType]')).toBe('content');
		expect(routeClassOf('/[contentType]/[slug]')).toBe('content');
		expect(routeClassOf('/shop')).toBe('shop');
		expect(routeClassOf('/shop/[slug]')).toBe('shop');
		expect(routeClassOf('/p/[slug]')).toBe('pages');
		for (const id of [
			'/admin',
			'/api/cart',
			'/cart',
			'/auth/login',
			'/profile',
			'/w/[token]',
			null,
			undefined,
			''
		]) {
			expect(routeClassOf(id)).toBeNull();
		}
	});
});

describe('cacheHeadersFor', () => {
	it('caches an anonymous 200 page of an enabled class', () => {
		expect(cacheHeadersFor(ON, anon, html)).toEqual(publicPageCache({ sMaxAge: 60, swr: 300 }));
		expect(cacheHeadersFor(ON, { ...anon, method: 'HEAD' }, html)?.['cache-control']).toMatch(
			/^public, max-age=0, s-maxage=60/
		);
	});
	it('does nothing for a class that is not switched on, and by default', () => {
		expect(cacheHeadersFor({}, anon, html)).toBeNull();
		expect(cacheHeadersFor(parsePublicCacheSetting('shop:30'), anon, html)).toBeNull();
	});
	it('marks a signed-in render private, and never caches one', () => {
		expect(cacheHeadersFor(ON, { ...anon, signedIn: true }, html)).toEqual(PRIVATE_NO_STORE);
		expect(cacheHeadersFor(ON, { ...anon, hasAuthorization: true }, html)).toEqual(
			PRIVATE_NO_STORE
		);
	});
	it('leaves alone: cookies, errors, redirects, non-HTML, writes, and a route that chose its own header', () => {
		expect(cacheHeadersFor(ON, anon, { ...html, hasSetCookie: true })).toBeNull();
		expect(cacheHeadersFor(ON, anon, { ...html, status: 404 })).toBeNull();
		expect(cacheHeadersFor(ON, anon, { ...html, status: 302 })).toBeNull();
		expect(cacheHeadersFor(ON, anon, { ...html, contentType: 'application/json' })).toBeNull();
		expect(cacheHeadersFor(ON, anon, { ...html, contentType: null })).toBeNull();
		expect(cacheHeadersFor(ON, { ...anon, method: 'POST' }, html)).toBeNull();
		expect(cacheHeadersFor(ON, anon, { ...html, hasCacheControl: true })).toBeNull();
	});

	it('property: a shared-cache header is never produced for a signed-in, credentialed or cookie-setting response', () => {
		const route = fc.constantFrom(
			'/',
			'/[contentType]',
			'/shop/[slug]',
			'/p/[slug]',
			'/admin',
			'/cart',
			null
		);
		fc.assert(
			fc.property(
				route,
				fc.constantFrom('GET', 'HEAD', 'POST', 'PUT', 'DELETE'),
				fc.boolean(),
				fc.boolean(),
				fc.integer({ min: 100, max: 599 }),
				fc.constantFrom('text/html', 'application/json', null),
				fc.boolean(),
				fc.boolean(),
				fc.subarray([...ROUTE_CLASSES]),
				(routeId, method, signedIn, auth, status, contentType, cookie, cc, classes) => {
					const policy = parsePublicCacheSetting(classes.map((c) => `${c}:60`).join(','));
					const out = cacheHeadersFor(
						policy,
						{ method, routeId, signedIn, hasAuthorization: auth },
						{ status, contentType, hasSetCookie: cookie, hasCacheControl: cc }
					);
					const shared = out?.['cache-control']?.startsWith('public') ?? false;
					if (shared && (signedIn || auth || cookie || cc || status !== 200)) return false;
					if (shared && method !== 'GET' && method !== 'HEAD') return false;
					// private/no-store only ever for an enabled class
					if (out === PRIVATE_NO_STORE) {
						const cls = routeClassOf(routeId);
						if (!cls || !policy[cls]) return false;
					}
					return true;
				}
			)
		);
	});
});

describe('publicCacheHandler', () => {
	function run(opts: {
		env?: Record<string, string>;
		user?: unknown;
		res?: Response;
		routeId?: string;
	}) {
		const event = {
			request: new Request('https://x.test/', { method: 'GET' }),
			route: { id: opts.routeId ?? '/' },
			locals: { user: opts.user },
			platform: opts.env ? { env: opts.env } : undefined
		} as unknown as RequestEvent;
		const res = opts.res ?? new Response('<p>hi</p>', { headers: { 'content-type': 'text/html' } });
		return publicCacheHandler({ event, resolve: async () => res });
	}
	it('does nothing when the setting is absent', async () => {
		const r = await run({});
		expect(r.headers.get('cache-control')).toBeNull();
	});
	it('caches an anonymous page when switched on', async () => {
		const r = await run({ env: { PUBLIC_PAGE_CACHE: 'home:60' } });
		expect(r.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
		expect(r.headers.get('cdn-cache-control')).toBe(
			'public, s-maxage=60, stale-while-revalidate=300'
		);
	});
	it('keeps a signed-in page out of every cache', async () => {
		const r = await run({ env: { PUBLIC_PAGE_CACHE: 'home:60' }, user: { id: 'u' } });
		expect(r.headers.get('cache-control')).toBe('private, no-store');
	});
	it('does not touch a response that sets a cookie', async () => {
		// The test runtime's Response drops Set-Cookie (a forbidden header name), so stub `has`.
		const res = new Response('x', { headers: { 'content-type': 'text/html' } });
		const has = res.headers.has.bind(res.headers);
		res.headers.has = (n: string) => n.toLowerCase() === 'set-cookie' || has(n);
		const r = await run({ env: { PUBLIC_PAGE_CACHE: 'home:60' }, res });
		expect(r.headers.get('cache-control')).toBeNull();
	});
	it('copes with immutable headers by copying the response', async () => {
		const res = Response.redirect('https://x.test/y', 302);
		const html = new Response('x', { headers: { 'content-type': 'text/html' } });
		Object.defineProperty(html.headers, 'set', {
			value: () => {
				throw new TypeError('immutable');
			}
		});
		const r = await run({ env: { PUBLIC_PAGE_CACHE: 'home:60' }, res: html });
		expect(r.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
		expect(r.headers.get('cdn-cache-control')).toBe(
			'public, s-maxage=60, stale-while-revalidate=300'
		);
		expect(res.status).toBe(302);
	});
});
