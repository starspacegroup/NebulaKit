/**
 * Edge-cache headers for anonymous public pages (docs/PUBLIC_PAGE_CACHE.md).
 *
 * The defence against a viral spike spending the Cloudflare free-tier Function budget: anonymous HTML
 * gets `s-maxage=N` with `stale-while-revalidate=M` for the edge, so thousands of hits collapse to
 * about one render per window. Ported from AgapeVerse's `cache-control.ts`, but opt-in per route class
 * and applied in one place (`publicCacheHandler` in hooks.server.ts) instead of in each page load.
 *
 * OFF BY DEFAULT. Nothing is cached until the `PUBLIC_PAGE_CACHE` variable names a route class:
 *
 *   PUBLIC_PAGE_CACHE="home:60,content:120:600,shop:60"      # class:sMaxAge[:swr], comma separated
 *
 * Never cached, whatever the setting: a request from a signed-in user (it gets `private, no-store`
 * instead, so a per-user render is never shared), a request that carries credentials, a response that
 * sets a cookie, a response that is not a 200 HTML page, anything but GET/HEAD, and a response whose
 * route already chose its own Cache-Control.
 *
 * Trade-off: a cache hit never reaches the Worker, so the page-view counter does not see it. Turn this
 * on when traffic matters more than exact view counts.
 */

export interface PublicCacheOptions {
	/** Fresh window at the edge, in seconds. */
	sMaxAge: number;
	/** How long the edge may serve stale while revalidating. Defaults to 5x. */
	swr?: number;
}

export function publicPageCache({ sMaxAge, swr }: PublicCacheOptions): Record<string, string> {
	const staleWhileRevalidate = swr ?? sMaxAge * 5;
	// Only the edge may serve stale. A browser must ask each time, or a deploy shows up late.
	return {
		'cache-control': `public, max-age=0, s-maxage=${sMaxAge}`,
		'cdn-cache-control': `public, s-maxage=${sMaxAge}, stale-while-revalidate=${staleWhileRevalidate}`
	};
}

/**
 * For an HTML response that chose nothing itself: keep it, but ask the server before each use, so a
 * deploy is visible on the next load (docs/CACHING.md).
 */
export function htmlRevalidation(signedIn: boolean): string {
	return signedIn ? 'private, no-cache' : 'public, max-age=0, must-revalidate';
}

/** For authenticated or personalized responses: never cache at any layer. */
export const PRIVATE_NO_STORE: Record<string, string> = {
	'cache-control': 'private, no-store'
};

/** The route classes that can be switched on. */
export const ROUTE_CLASSES = ['home', 'content', 'shop', 'pages'] as const;
export type RouteClass = (typeof ROUTE_CLASSES)[number];

/** One year is already beyond what an edge keeps; the cap stops a typo from pinning a page for ever. */
export const MAX_S_MAXAGE = 86_400;

export type CachePolicy = Partial<Record<RouteClass, Required<PublicCacheOptions>>>;

/** Parse `class:sMaxAge[:swr]` entries. Unknown classes and bad numbers are ignored: a typo means off. */
export function parsePublicCacheSetting(value: string | undefined | null): CachePolicy {
	const policy: CachePolicy = {};
	for (const entry of String(value ?? '').split(',')) {
		const [name, s, w] = entry.trim().split(':');
		if (!(ROUTE_CLASSES as readonly string[]).includes(name)) continue;
		if (!/^\d+$/.test(s ?? '')) continue;
		const sMaxAge = Number(s);
		if (sMaxAge < 1 || sMaxAge > MAX_S_MAXAGE) continue;
		const swr =
			w !== undefined && /^\d+$/.test(w) ? Math.min(Number(w), MAX_S_MAXAGE * 7) : sMaxAge * 5;
		policy[name as RouteClass] = { sMaxAge, swr };
	}
	return policy;
}

/** Which class a SvelteKit route id belongs to, or null for everything else (admin, api, auth, cart...). */
export function routeClassOf(routeId: string | null | undefined): RouteClass | null {
	if (!routeId) return null;
	if (routeId === '/') return 'home';
	if (routeId === '/[contentType]' || routeId.startsWith('/[contentType]/')) return 'content';
	if (routeId === '/shop' || routeId.startsWith('/shop/')) return 'shop';
	if (routeId.startsWith('/p/')) return 'pages';
	return null;
}

export interface CacheRequest {
	method: string;
	routeId: string | null | undefined;
	signedIn: boolean;
	hasAuthorization: boolean;
}

export interface CacheResponse {
	status: number;
	contentType: string | null;
	hasSetCookie: boolean;
	hasCacheControl: boolean;
}

/**
 * The headers to add to a response, or null to leave it alone. Pure, so the rules are property-tested.
 * `PRIVATE_NO_STORE` is only ever returned for a class that is switched on.
 */
export function cacheHeadersFor(
	policy: CachePolicy,
	req: CacheRequest,
	res: CacheResponse
): Record<string, string> | null {
	const cls = routeClassOf(req.routeId);
	const rule = cls ? policy[cls] : undefined;
	if (!rule) return null;
	if (req.method !== 'GET' && req.method !== 'HEAD') return null;
	if (!(res.contentType ?? '').toLowerCase().startsWith('text/html')) return null;
	if (res.hasCacheControl) return null;
	if (res.hasSetCookie) return null;
	if (req.signedIn || req.hasAuthorization) return PRIVATE_NO_STORE;
	if (res.status !== 200) return null;
	return publicPageCache(rule);
}
