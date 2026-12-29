// Where logout sends you: back to the page you were on.
//
// - From a public page, the same page, now signed out.
// - From a page that needs a sign-in, /auth/login?next=<that page>, so signing in again
//   returns you to it (after-login.ts) instead of a page you would only be bounced from.
// - With no usable `next`, /auth/login, as it always was.
//
// `next` is checked with `safeNext` (a plain path on this site, never another host), so logout
// cannot be turned into an open redirect.
import { safeNext } from './after-login';

/** Areas that need a sign-in. A signed-out visitor to one of them is sent to the login page. */
const LOGIN_REQUIRED = ['/admin', '/profile', '/wishlists', '/auth/change-password'];

export function requiresLogin(path: string): boolean {
	const pathname = path.split(/[?#]/)[0];
	return LOGIN_REQUIRED.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

export function logoutTarget(next: string | null | undefined): string {
	const safe = safeNext(next);
	if (!safe) return '/auth/login';
	if (safe === '/auth/login' || safe.startsWith('/auth/login?')) return safe;
	// Any other /auth page (signup, reset...) or the logout route itself: the login page.
	if (safe.startsWith('/auth') || safe.startsWith('/api/')) return '/auth/login';
	if (requiresLogin(safe)) return `/auth/login?next=${encodeURIComponent(safe)}`;
	return safe;
}
