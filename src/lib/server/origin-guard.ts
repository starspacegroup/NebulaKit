/**
 * Same-origin guard for cookie-authenticated writes (docs/ORIGIN_GUARD.md).
 *
 * SvelteKit's own `csrf.checkOrigin` covers form-encoded posts only; a JSON
 * `fetch` to `/api/...` with the session cookie is not covered, and
 * `SameSite=Lax` is the only other brake. This closes it at the hook for EVERY
 * unsafe method, so a route cannot forget:
 *
 *  - GET, HEAD and OPTIONS pass (they must never mutate);
 *  - webhooks and cron are machine callers with their own secret: exempt;
 *  - a request with an `Authorization` header (site API keys, bearer secrets) is
 *    not using the ambient cookie: exempt;
 *  - a request without the session cookie has nothing to ride on: exempt (the
 *    public contact, subscribe and waitlist forms);
 *  - otherwise the request must be same-origin: `Origin`, else `Referer`, else
 *    `Sec-Fetch-Site`. `Origin: null` and any cross-site signal are refused. A
 *    request carrying none of the three is not from a browser (every browser
 *    sends at least one on a cross-site write), so it carries no CSRF risk.
 */
import { publicOrigin } from '$lib/utils/public-origin';

/** Paths exempt from the check, by whole path segment. The tested contract. */
export const ORIGIN_EXEMPT_PREFIXES: readonly string[] = ['/api/v1/webhooks', '/api/cron'];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isOriginExempt(pathname: string): boolean {
	return ORIGIN_EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export interface OriginCheckInput {
	method: string;
	pathname: string;
	/** The origins this site answers as (request URL origin and the public one). */
	allowedOrigins: readonly string[];
	hasSessionCookie: boolean;
	hasAuthorizationHeader: boolean;
	origin: string | null;
	referer: string | null;
	secFetchSite: string | null;
}

export type OriginVerdict = 'allow' | 'exempt' | 'deny';

function originOf(value: string | null): string | null {
	if (!value) return null;
	try {
		return new URL(value).origin;
	} catch {
		return null;
	}
}

/** The pure decision; no request object, so it is property-testable. */
export function checkOrigin(input: OriginCheckInput): OriginVerdict {
	if (SAFE_METHODS.has(input.method.toUpperCase())) return 'exempt';
	if (isOriginExempt(input.pathname)) return 'exempt';
	if (input.hasAuthorizationHeader || !input.hasSessionCookie) return 'exempt';

	if (input.origin !== null) {
		// `null` (a sandboxed frame, some redirects) and anything unparseable never match.
		const origin = originOf(input.origin);
		return origin !== null && input.allowedOrigins.includes(origin) ? 'allow' : 'deny';
	}
	if (input.referer) {
		const origin = originOf(input.referer);
		return origin !== null && input.allowedOrigins.includes(origin) ? 'allow' : 'deny';
	}
	const fetchSite = input.secFetchSite?.toLowerCase() ?? null;
	if (fetchSite !== null) {
		return fetchSite === 'same-origin' || fetchSite === 'none' ? 'allow' : 'deny';
	}
	return 'allow';
}

export function originInputFor(event: {
	request: Request;
	url: URL;
	cookies: { get(name: string): string | undefined };
}): OriginCheckInput {
	const h = event.request.headers;
	return {
		method: event.request.method,
		pathname: event.url.pathname,
		allowedOrigins: [...new Set([event.url.origin, publicOrigin(event.url, h)])],
		hasSessionCookie: Boolean(event.cookies.get('session')),
		hasAuthorizationHeader: h.has('authorization'),
		origin: h.get('origin'),
		referer: h.get('referer'),
		secFetchSite: h.get('sec-fetch-site')
	};
}

export function crossSiteResponse(): Response {
	return new Response(JSON.stringify({ message: 'Cross-site request refused.' }), {
		status: 403,
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
	});
}
