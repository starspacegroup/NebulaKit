import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { publicOrigin } from '../../src/lib/utils/public-origin';

const h = (v?: string) => new Headers(v === undefined ? {} : { 'x-forwarded-proto': v });

describe('publicOrigin', () => {
	it('upgrades http to https when the proxy says https', () => {
		expect(publicOrigin(new URL('http://x.trycloudflare.com/a?b=1'), h('https'))).toBe(
			'https://x.trycloudflare.com'
		);
		expect(publicOrigin(new URL('http://localhost:5173/'), h('HTTPS, http'))).toBe(
			'https://localhost:5173'
		);
	});
	it('keeps the request origin otherwise', () => {
		expect(publicOrigin(new URL('http://localhost:5173/'))).toBe('http://localhost:5173');
		expect(publicOrigin(new URL('http://localhost:5173/'), null)).toBe('http://localhost:5173');
		expect(publicOrigin(new URL('http://a.test/'), h('http'))).toBe('http://a.test');
		expect(publicOrigin(new URL('http://a.test/'), h(''))).toBe('http://a.test');
	});
	it('never downgrades https', () => {
		expect(publicOrigin(new URL('https://a.test/'), h('http'))).toBe('https://a.test');
	});

	const host = fc.domain();
	const proto = fc.oneof(fc.constantFrom('http', 'https', 'HTTPS', ' https ', ''), fc.string());
	it('property: same host, https stays https, only ever upgrades', () => {
		fc.assert(
			fc.property(
				host,
				fc.constantFrom('http:', 'https:'),
				proto,
				fc.webPath(),
				(d, scheme, p, path) => {
					const url = new URL(`${scheme}//${d}${path.startsWith('/') ? path : `/${path}`}`);
					const out = new URL(publicOrigin(url, h(p)));
					expect(out.host).toBe(url.host);
					if (url.protocol === 'https:') expect(out.protocol).toBe('https:');
					if (p.split(',')[0].trim().toLowerCase() !== 'https')
						expect(out.protocol).toBe(url.protocol);
					expect(publicOrigin(url, h(p))).toBe(out.origin);
				}
			)
		);
	});
});
