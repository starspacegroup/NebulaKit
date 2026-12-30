/**
 * Offline support: the pure decisions the service worker makes, and the
 * registration switch. Kept free of worker globals so they can be tested.
 *
 * The rule that matters: never keep anything private. Admin, API, auth, setup
 * and cart paths, anything sent with credentials, and any response marked
 * `private` or `no-store` go straight to the network and never into a cache.
 */

/** Paths that are never intercepted or stored. */
export const NEVER_CACHE_PREFIXES = [
	'/admin',
	'/api',
	'/auth',
	'/setup',
	'/cart',
	'/account',
	'/service-worker.js'
] as const;

export const OFFLINE_FALLBACK = '/offline.html';

export type RouteDecision = 'bypass' | 'precache' | 'network-first';

export interface RequestInfo {
	method: string;
	/** Full request URL. */
	url: string;
	origin: string;
	/** `request.mode`. */
	mode: string;
	hasAuthorization: boolean;
	/** Everything precached: path plus query, as the pages ask for it. */
	precached: ReadonlySet<string>;
}

export function isNeverCachedPath(pathname: string): boolean {
	if (pathname.endsWith('/__data.json')) return true;
	return NEVER_CACHE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

/** What the worker does with a request. */
export function routeRequest(req: RequestInfo): RouteDecision {
	if (req.method !== 'GET') return 'bypass';
	let url: URL;
	try {
		url = new URL(req.url);
	} catch {
		return 'bypass';
	}
	if (url.origin !== req.origin) return 'bypass';
	if (req.hasAuthorization) return 'bypass';
	if (isNeverCachedPath(url.pathname)) return 'bypass';
	if (req.precached.has(url.pathname + url.search)) return 'precache';
	if (req.mode === 'navigate') return 'network-first';
	return 'bypass';
}

/** Whether a network response may be kept for offline use. */
export function shouldStore(res: {
	ok: boolean;
	type: string;
	cacheControl: string | null;
	hasSetCookie?: boolean;
}): boolean {
	if (!res.ok || res.hasSetCookie) return false;
	if (res.type !== 'basic') return false;
	const cc = (res.cacheControl ?? '').toLowerCase();
	return !/\b(no-store|private|no-cache)\b/.test(cc);
}

export function cacheName(slug: string, version: string): string {
	return `${slug}-${version}`;
}

/** Caches of this site from an older build: same slug prefix, other version. */
export function staleCaches(keys: readonly string[], slug: string, current: string): string[] {
	return keys.filter((k) => k.startsWith(slug + '-') && k !== current);
}

/** Every cache of this site, for switching offline support off. */
export function allSiteCaches(keys: readonly string[], slug: string): string[] {
	return keys.filter((k) => k.startsWith(slug + '-'));
}

interface WorkerHost {
	serviceWorker?: {
		register(url: string): Promise<unknown>;
		getRegistrations(): Promise<readonly { unregister(): Promise<boolean> }[]>;
	};
}
interface CacheHost {
	keys(): Promise<string[]>;
	delete(key: string): Promise<boolean>;
}

/**
 * Register the worker when `enabled`; otherwise unregister any left over and
 * delete this site's caches. Never throws.
 */
export async function syncServiceWorker(
	enabled: boolean,
	nav: WorkerHost,
	caches: CacheHost | undefined,
	slug: string
): Promise<'registered' | 'removed' | 'unsupported' | 'failed'> {
	const sw = nav.serviceWorker;
	if (!sw) return 'unsupported';
	try {
		if (enabled) {
			await sw.register('/service-worker.js');
			return 'registered';
		}
		const regs = await sw.getRegistrations();
		await Promise.all(regs.map((r) => r.unregister()));
		if (caches) {
			const keys = allSiteCaches(await caches.keys(), slug);
			await Promise.all(keys.map((k) => caches.delete(k)));
		}
		return 'removed';
	} catch {
		return 'failed';
	}
}
