import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canonicalUrl } from './canonical';
import { site } from '$lib/site.config';

describe('canonicalUrl', () => {
	it('joins the site origin and the path', () => {
		expect(canonicalUrl({ path: '/blog/hello' })).toBe(`${site.url}/blog/hello`);
		expect(canonicalUrl({ path: '/' })).toBe(`${site.url}/`);
		expect(canonicalUrl({ path: '' })).toBe(`${site.url}/`);
		expect(canonicalUrl({ path: 'about' })).toBe(`${site.url}/about`);
	});
	it('drops the query and fragment', () => {
		expect(canonicalUrl({ path: '/shop?page=2&utm=x#top' })).toBe(`${site.url}/shop`);
		expect(canonicalUrl({ path: '/?x=1' })).toBe(`${site.url}/`);
		expect(canonicalUrl({ path: '?x=1' })).toBe(`${site.url}/`);
	});
	it('skips noindex pages', () => {
		expect(canonicalUrl({ path: '/admin', noindex: true })).toBe('');
		expect(canonicalUrl({ path: '/a', url: 'https://x.test/a', noindex: true })).toBe('');
	});
	it('lets an absolute explicit url win, ignores a relative one', () => {
		expect(canonicalUrl({ path: '/a', url: 'https://x.test/a' })).toBe('https://x.test/a');
		expect(canonicalUrl({ path: '/a', url: '/b' })).toBe(`${site.url}/a`);
		expect(canonicalUrl({ path: '/a', url: null })).toBe(`${site.url}/a`);
	});
	it('never lets a path change the origin (property)', () => {
		fc.assert(
			fc.property(fc.string(), (p) => {
				const out = canonicalUrl({ path: p });
				expect(out.startsWith(`${site.url}/`)).toBe(true);
				expect(out).not.toMatch(/[?#]/);
				expect(new URL(out).origin).toBe(new URL(site.url).origin);
			})
		);
	});
});
