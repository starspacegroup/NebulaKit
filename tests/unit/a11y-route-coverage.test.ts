import { describe, expect, it } from 'vitest';
import { SITEMAP_EXCLUDED_ROUTES, SITEMAP_ROUTES } from '../../src/lib/agent-discovery';
import { A11Y_WAIVERS } from '../a11y/allowlist';
import { A11Y_EXCLUDED, DYNAMIC_SAMPLES, isDynamic, pageRoutes } from '../a11y/routes';

/**
 * The axe gate visits every page (tests/e2e/accessibility.test.ts). This test makes
 * sure no page can slip past it: each route is audited, sampled, or excluded with a
 * reason, and nothing in those lists is stale.
 */
const routes = pageRoutes();

describe('accessibility gate covers every route', () => {
	it('finds the page routes', () => {
		expect(routes.length).toBeGreaterThan(40);
		expect(routes).toContain('/');
		expect(routes).toContain('/admin');
	});

	it('audits, samples, or excludes (with a reason) each page route', () => {
		const unhandled = routes.filter((r) => {
			if (r in A11Y_EXCLUDED) return false;
			if (isDynamic(r)) return !(DYNAMIC_SAMPLES[r]?.length > 0);
			return false;
		});
		expect(unhandled, 'add a sample URL to DYNAMIC_SAMPLES or an entry to A11Y_EXCLUDED').toEqual(
			[]
		);
	});

	it('keeps the exclusion and sample lists current', () => {
		for (const [r, reason] of Object.entries(A11Y_EXCLUDED)) {
			expect(routes, `${r} is excluded but is not a route`).toContain(r);
			expect(reason.length, `${r} needs a real reason`).toBeGreaterThan(30);
			expect(DYNAMIC_SAMPLES[r], `${r} is both excluded and sampled`).toBeUndefined();
		}
		for (const [r, urls] of Object.entries(DYNAMIC_SAMPLES)) {
			expect(routes, `${r} is sampled but is not a route`).toContain(r);
			expect(isDynamic(r), `${r} is not dynamic: it is audited as is`).toBe(true);
			expect(urls.length).toBeGreaterThan(0);
		}
	});

	it('audits every page in the sitemap', () => {
		for (const { path } of SITEMAP_ROUTES) {
			if (path === '/') continue;
			const audited = routes.includes(path) && !(path in A11Y_EXCLUDED);
			// Landing pages are dynamic ([family]/[slug]) and empty while the examples ship.
			const dynamicPage = routes.some((r) => isDynamic(r) && r.startsWith('/[family'));
			expect(audited || dynamicPage, `${path} is in the sitemap and not audited`).toBe(true);
		}
	});

	it('knows every top-level page as sitemap or excluded', () => {
		const tops = new Set(routes.map((r) => r.split('/')[1]).filter(Boolean));
		const known = new Set([
			...SITEMAP_ROUTES.map((r) => r.path.split('/')[1]),
			...Object.keys(SITEMAP_EXCLUDED_ROUTES)
		]);
		expect([...tops].filter((t) => !known.has(t))).toEqual([]);
	});

	it('every waiver names a real route, a selector, and a reason', () => {
		for (const w of A11Y_WAIVERS) {
			expect(
				routes.some((r) => r === w.route || isDynamic(r)),
				w.route
			).toBe(true);
			expect(w.selector.length).toBeGreaterThan(2);
			expect(w.reason.length).toBeGreaterThan(40);
		}
	});
});
