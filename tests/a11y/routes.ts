/**
 * Which pages the accessibility gate (tests/e2e/accessibility.test.ts) audits.
 *
 * The page list is DERIVED from the route tree (every `+page.svelte` under
 * src/routes), so a new route is covered the moment it exists. A page that
 * cannot be audited the plain way has to appear in exactly one of two places,
 * each with a reason:
 *
 *  - DYNAMIC_SAMPLES: a `[param]` route, with the concrete URL(s) to audit.
 *  - A11Y_EXCLUDED: a route the gate does not visit, and why.
 *
 * tests/unit/a11y-route-coverage.test.ts fails when a route is in neither, when an
 * entry points at a route that no longer exists, and when a public sitemap page
 * is not audited. See docs/ACCESSIBILITY.md ("Adding a route").
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROUTES_DIR = join(process.cwd(), 'src/routes');

/** The route pattern of every +page.svelte, e.g. `/shop/[slug]`, `/admin/users`. */
export function pageRoutes(dir = ROUTES_DIR): string[] {
	const out: string[] = [];
	const walk = (d: string) => {
		for (const name of readdirSync(d)) {
			const full = join(d, name);
			if (statSync(full).isDirectory()) walk(full);
			else if (name === '+page.svelte') {
				const rel = relative(dir, d).split('\\').join('/');
				out.push(rel === '' ? '/' : `/${rel}`);
			}
		}
	};
	walk(dir);
	return out.sort();
}

export const isDynamic = (route: string) => /\[/.test(route);
export const isAdminRoute = (route: string) => route === '/admin' || route.startsWith('/admin/');

/**
 * Dynamic routes, with concrete URLs to audit. Every sample must render the page
 * itself (not the 404), so a sample needs the data it asks for: SEED_STEPS in
 * tests/a11y/seed.ts creates it before the audit.
 */
export const DYNAMIC_SAMPLES: Record<string, string[]> = {
	'/[contentType]': ['/blog'],
	'/[contentType]/[slug]': ['/blog/a11y-sample-post'],
	'/p/[slug]': ['/p/a11y-sample'],
	'/shop/[slug]': ['/shop/a11y-sample'],
	'/auctions/[slug]': ['/auctions/a11y-sample-auction'],
	// No subscriber token can be made without turning the list on, so this is the page a
	// stale or mistyped link lands on. It is the same component with its not-found state.
	'/unsubscribe/[token]': ['/unsubscribe/a11y-sample-token'],
	'/wishlists/[id]': ['/wishlists/{wishlistId}'],
	'/w/[token]': ['/w/{wishlistToken}'],
	'/admin/cms/[type]': ['/admin/cms/blog'],
	'/admin/cms/[type]/new': ['/admin/cms/blog/new'],
	'/admin/cms/[type]/[id]': ['/admin/cms/blog/{cmsItemId}'],
	'/admin/contact-form-submission/[id]': ['/admin/contact-form-submission/{submissionId}'],
	'/admin/orders/[id]': ['/admin/orders/{orderId}'],
	'/admin/pages/[slug]': ['/admin/pages/a11y-sample']
};

/** Routes the gate does not visit. One real reason each. */
export const A11Y_EXCLUDED: Record<string, string> = {
	'/[family=landingFamily]':
		'Landing pages come from LANDING in src/lib/landing, which is empty while the example content ships, so the route has no page to render here. A site that adds landing pages adds a sample URL.',
	'/[family=landingFamily]/[slug]':
		'Same as /[family=landingFamily]: no landing page exists until a site defines one.'
};

/** Routes that need a signed-in session; the gate signs in as the owner for them. */
export const needsSignIn = (route: string) =>
	isAdminRoute(route) ||
	route === '/profile' ||
	route === '/wishlists' ||
	route.startsWith('/wishlists/');

/** Every URL the gate audits: static pages as they are, dynamic ones by their samples. */
export const auditedUrls = (): { route: string; url: string }[] =>
	pageRoutes()
		.filter((r) => !(r in A11Y_EXCLUDED))
		.flatMap((r) =>
			isDynamic(r)
				? (DYNAMIC_SAMPLES[r] ?? []).map((url) => ({ route: r, url }))
				: [{ route: r, url: r }]
		);
