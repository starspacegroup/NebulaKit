import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
	allSiteCaches,
	cacheName,
	isNeverCachedPath,
	routeRequest,
	shouldStore,
	staleCaches,
	syncServiceWorker,
	type RequestInfo
} from './offline';

const origin = 'https://x.test';
const req = (over: Partial<RequestInfo> = {}): RequestInfo => ({
	method: 'GET',
	url: `${origin}/about`,
	origin,
	mode: 'navigate',
	hasAuthorization: false,
	precached: new Set(['/_app/a.js', '/offline.html']),
	...over
});

describe('routeRequest', () => {
	it('navigations are network-first, precached files cache-first', () => {
		expect(routeRequest(req())).toBe('network-first');
		expect(routeRequest(req({ url: `${origin}/_app/a.js`, mode: 'no-cors' }))).toBe('precache');
	});
	it('bypasses writes, other origins, credentials, junk URLs and non-page fetches', () => {
		expect(routeRequest(req({ method: 'POST' }))).toBe('bypass');
		expect(routeRequest(req({ url: 'https://other.test/about' }))).toBe('bypass');
		expect(routeRequest(req({ hasAuthorization: true }))).toBe('bypass');
		expect(routeRequest(req({ url: 'not a url' }))).toBe('bypass');
		expect(routeRequest(req({ mode: 'cors' }))).toBe('bypass');
	});
	it('never touches private areas', () => {
		for (const p of [
			'/admin',
			'/admin/users',
			'/api/me',
			'/auth/login',
			'/setup',
			'/cart',
			'/shop/__data.json',
			'/service-worker.js'
		]) {
			expect(routeRequest(req({ url: origin + p }))).toBe('bypass');
		}
		expect(routeRequest(req({ url: origin + '/administrators' }))).toBe('network-first');
	});
	it('property: anything under a private prefix is bypassed, even if precached', () => {
		fc.assert(
			fc.property(
				fc.constantFrom('/admin', '/api', '/auth', '/setup', '/cart'),
				fc.stringMatching(/^[a-z0-9/]{0,20}$/),
				fc.constantFrom('navigate', 'cors', 'no-cors'),
				(prefix, rest, mode) => {
					const path = `${prefix}/${rest}`;
					expect(routeRequest(req({ url: origin + path, mode, precached: new Set([path]) }))).toBe(
						'bypass'
					);
					expect(isNeverCachedPath(path)).toBe(true);
				}
			)
		);
	});
});

describe('shouldStore', () => {
	const ok = { ok: true, type: 'basic', cacheControl: 'public, max-age=60' };
	it('keeps plain public responses', () => {
		expect(shouldStore(ok)).toBe(true);
		expect(shouldStore({ ...ok, cacheControl: null })).toBe(true);
	});
	it('refuses errors, cookies, opaque, and private/no-store/no-cache', () => {
		expect(shouldStore({ ...ok, ok: false })).toBe(false);
		expect(shouldStore({ ...ok, hasSetCookie: true })).toBe(false);
		expect(shouldStore({ ...ok, type: 'opaque' })).toBe(false);
		for (const cc of ['private', 'no-store', 'No-Cache', 'public, no-store'])
			expect(shouldStore({ ...ok, cacheControl: cc })).toBe(false);
	});
});

describe('cache names', () => {
	it('deletes only this site older builds', () => {
		const cur = cacheName('nk', 'v2');
		expect(cur).toBe('nk-v2');
		const keys = ['nk-v1', 'nk-v2', 'other-v1', 'nkx'];
		expect(staleCaches(keys, 'nk', cur)).toEqual(['nk-v1']);
		expect(allSiteCaches(keys, 'nk')).toEqual(['nk-v1', 'nk-v2']);
	});
});

describe('syncServiceWorker', () => {
	const unreg = vi.fn(async () => true);
	const mk = () => ({
		serviceWorker: {
			register: vi.fn(async () => ({})),
			getRegistrations: vi.fn(async () => [{ unregister: unreg }])
		}
	});
	const caches = () => ({
		keys: vi.fn(async () => ['nk-1', 'other']),
		delete: vi.fn(async () => true)
	});
	it('registers when enabled', async () => {
		const nav = mk();
		expect(await syncServiceWorker(true, nav, caches(), 'nk')).toBe('registered');
		expect(nav.serviceWorker.register).toHaveBeenCalledWith('/service-worker.js');
	});
	it('removes workers and caches when disabled', async () => {
		const c = caches();
		expect(await syncServiceWorker(false, mk(), c, 'nk')).toBe('removed');
		expect(unreg).toHaveBeenCalled();
		expect(c.delete).toHaveBeenCalledWith('nk-1');
		expect(c.delete).not.toHaveBeenCalledWith('other');
		expect(await syncServiceWorker(false, mk(), undefined, 'nk')).toBe('removed');
	});
	it('reports unsupported and failure without throwing', async () => {
		expect(await syncServiceWorker(true, {}, undefined, 'nk')).toBe('unsupported');
		const bad = {
			serviceWorker: {
				register: async () => Promise.reject(new Error('x')),
				getRegistrations: async () => []
			}
		};
		expect(await syncServiceWorker(true, bad, undefined, 'nk')).toBe('failed');
	});
});
