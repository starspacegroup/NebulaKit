import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { httpsRedirect } from '../../src/lib/server/canonical-host';
import { canonicalHostHandler } from '../../src/hooks.server';

const go = (url: string, headers: Record<string, string>, method = 'GET') =>
	httpsRedirect(new URL(url), method, new Headers(headers));

describe('httpsRedirect', () => {
	it('sends a plain-HTTP visitor (cf-visitor) to the same address on HTTPS', () => {
		const r = go('http://example.com/a/b?x=1', { 'cf-visitor': '{"scheme":"http"}' })!;
		expect(r.status).toBe(301);
		expect(r.headers.get('location')).toBe('https://example.com/a/b?x=1');
	});
	it('reads x-forwarded-proto too, first value only', () => {
		const r = go('http://example.com/', { 'x-forwarded-proto': 'http, https' })!;
		expect(r.headers.get('location')).toBe('https://example.com/');
	});
	it('uses 308 for anything that is not a read, so the body survives', () => {
		for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) {
			expect(go('http://example.com/x', { 'cf-visitor': '{"scheme":"http"}' }, m)!.status).toBe(
				308
			);
		}
	});
	it('leaves HTTPS, local development and unreadable headers alone', () => {
		expect(go('http://localhost:4238/', {})).toBeNull();
		expect(go('https://example.com/', { 'cf-visitor': '{"scheme":"https"}' })).toBeNull();
		expect(go('https://example.com/', { 'x-forwarded-proto': 'https' })).toBeNull();
		expect(go('http://example.com/', { 'cf-visitor': 'not json' })).toBeNull();
		expect(go('http://example.com/', { 'cf-visitor': '{"scheme":5}' })).toBeNull();
		expect(go('http://example.com/', { 'cf-visitor': 'null' })).toBeNull();
	});
	it('never redirects localhost, *.localhost or a bare address, whatever the headers say', () => {
		for (const host of ['localhost:5173', 'app.localhost', '127.0.0.1:8788', '[::1]:3000']) {
			expect(go(`http://${host}/`, { 'x-forwarded-proto': 'http' })).toBeNull();
		}
	});
	it('exempts webhook and cron paths, which cannot follow a redirect', () => {
		expect(
			go('http://example.com/api/v1/webhooks/stripe', { 'x-forwarded-proto': 'http' })
		).toBeNull();
		expect(go('http://example.com/api/cron', { 'x-forwarded-proto': 'http' })).toBeNull();
		expect(go('http://example.com/api/cronx', { 'x-forwarded-proto': 'http' })).not.toBeNull();
	});
	it('prefers cf-visitor over x-forwarded-proto', () => {
		expect(
			go('http://example.com/', { 'cf-visitor': '{"scheme":"https"}', 'x-forwarded-proto': 'http' })
		).toBeNull();
	});
	it('keeps the host, path and query, and drops the port, for any address (property)', () => {
		fc.assert(
			fc.property(
				fc.webPath(),
				fc.webQueryParameters(),
				fc.integer({ min: 1, max: 65535 }),
				(path, query, port) => {
					const url = new URL(`http://example.test:${port}${path}${query ? `?${query}` : ''}`);
					if (url.pathname.startsWith('/api/cron') || url.pathname.startsWith('/api/v1/webhooks'))
						return;
					const r = httpsRedirect(url, 'GET', new Headers({ 'x-forwarded-proto': 'http' }))!;
					const to = new URL(r.headers.get('location')!);
					expect(to.protocol).toBe('https:');
					expect(to.port).toBe('');
					expect(to.hostname).toBe(url.hostname);
					expect(to.pathname).toBe(url.pathname);
					expect(to.search).toBe(url.search);
				}
			)
		);
	});
});

describe('canonicalHostHandler https step', () => {
	it('redirects a plain-http request before resolving, and not on localhost', async () => {
		let resolved = 0;
		const run = (url: string) =>
			canonicalHostHandler({
				event: {
					url: new URL(url),
					request: new Request(url, { headers: { 'x-forwarded-proto': 'http' } })
				} as never,
				resolve: async () => {
					resolved++;
					return new Response('page');
				}
			});
		const r = await run('http://example.com/p');
		expect(r.status).toBe(301);
		expect(resolved).toBe(0);
		expect((await run('http://localhost:5173/p')).status).toBe(200);
	});
});
