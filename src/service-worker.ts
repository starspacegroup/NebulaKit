/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />

/**
 * Offline worker. Registered only when `site.offline` is true (docs/OFFLINE.md).
 *
 * - Precaches the build and `static/` (including `/offline.html`) on install.
 * - Precached files are served cache-first: they are content-hashed.
 * - Page navigations are network-first; a good public response is kept, and when the
 *   network fails the kept copy, then `/offline.html`, answers.
 * - Admin, API, auth, setup, cart, `__data.json`, requests with credentials, and private
 *   responses are never touched. See `$lib/utils/offline.ts`, which holds the decisions.
 * - Caches of older builds are deleted when a new worker activates.
 */
import { build, files, version } from '$service-worker';
import { site } from '$lib/site.config';
import {
	OFFLINE_FALLBACK,
	cacheName,
	isNeverCachedPath,
	routeRequest,
	shouldStore,
	staleCaches
} from '$lib/utils/offline';

const worker = self as unknown as ServiceWorkerGlobalScope;
const CACHE = cacheName(site.slug, version);
const PRECACHE = [...build, ...files].filter((p) => !isNeverCachedPath(p));
const PRECACHED = new Set(PRECACHE);

worker.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(PRECACHE))
			.then(() => worker.skipWaiting())
	);
});

worker.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(staleCaches(keys, site.slug, CACHE).map((k) => caches.delete(k))))
			.then(() => worker.clients.claim())
	);
});

worker.addEventListener('fetch', (event) => {
	const request = event.request;
	const decision = routeRequest({
		method: request.method,
		url: request.url,
		origin: worker.location.origin,
		mode: request.mode,
		hasAuthorization: request.headers.has('authorization'),
		precached: PRECACHED
	});
	if (decision === 'bypass') return;
	event.respondWith(decision === 'precache' ? fromCache(request) : networkFirst(request));
});

async function fromCache(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE);
	return (await cache.match(new URL(request.url).pathname)) ?? fetch(request);
}

async function networkFirst(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE);
	try {
		const response = await fetch(request);
		if (
			shouldStore({
				ok: response.ok,
				type: response.type,
				cacheControl: response.headers.get('cache-control'),
				hasSetCookie: response.headers.has('set-cookie')
			})
		) {
			await cache.put(request, response.clone());
		}
		return response;
	} catch {
		return (
			(await cache.match(request)) ??
			(await cache.match(OFFLINE_FALLBACK)) ??
			new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain' } })
		);
	}
}
