/**
 * The signed-in user's side of wishlists (`/api/wishlists`, `/api/wishlist-addresses`). Unlike the
 * site API (`siteApi`, for admins and keys) the caller here is an ordinary user acting on their own
 * rows: every store call takes `user.id` and matches it in SQL, so another user's list or address
 * is a 404, never a 403 that confirms it exists.
 *
 * Writes must send JSON. A cross-site form post can carry the session cookie but cannot set
 * `Content-Type: application/json` without a preflight these routes never answer; that is the CSRF
 * guard, same as the site API's.
 */
import type { RequestEvent } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import { validateShippingAddress, WishlistError, type ShippingAddress } from '@nebulakit/commerce';
import { ApiError, apiJson, readJson } from '$lib/server/site-api';
import { revealSecret, sealSecret } from '$lib/server/secret-store';

export type AuthenticatedUser = NonNullable<App.Locals['user']>;

export interface UserApiContext {
	event: RequestEvent;
	db: D1Database;
	user: AuthenticatedUser;
}

export function userApi(
	handler: (ctx: UserApiContext) => Promise<Response>
): (event: RequestEvent) => Promise<Response> {
	return async (event) => {
		try {
			const db = (event.platform?.env as { DB?: D1Database } | undefined)?.DB;
			if (!db) return apiJson({ error: 'The site database is not available' }, 503);
			const user = event.locals.user;
			if (!user) throw new ApiError(401, 'Sign in to use wishlists');
			if (!['GET', 'HEAD'].includes(event.request.method)) {
				const type = event.request.headers.get('content-type') ?? '';
				if (!type.toLowerCase().startsWith('application/json')) {
					throw new ApiError(415, 'Send JSON (Content-Type: application/json)');
				}
			}
			return await handler({ event, db, user });
		} catch (err) {
			return failure(err);
		}
	};
}

/** Error → response for the routes that are public (the gift pages) and for `userApi`. */
export function failure(err: unknown): Response {
	if (err instanceof ApiError) {
		return apiJson(
			{ error: err.message, ...(err.details ? { details: err.details } : {}) },
			err.status
		);
	}
	if (err instanceof WishlistError) return apiJson({ error: err.message }, err.status);
	const status = (err as { status?: unknown })?.status;
	if (err instanceof Error && typeof status === 'number' && status >= 400 && status < 600) {
		return apiJson({ error: err.message }, status);
	}
	console.error('Wishlist API failure', err);
	return apiJson({ error: 'Internal error' }, 500);
}

export { readJson };

export const ADDRESS_PURPOSE = 'wishlist-address';

export async function sealAddress(
	platform: App.Platform | undefined,
	addressId: string,
	address: ShippingAddress
): Promise<string> {
	return sealSecret(platform, ADDRESS_PURPOSE, addressId, JSON.stringify(address));
}

/** Open a stored address. Null when it cannot be read; never throws. */
export async function openAddress(
	platform: App.Platform | undefined,
	addressId: string,
	sealed: string
): Promise<ShippingAddress | null> {
	const revealed = await revealSecret(platform, ADDRESS_PURPOSE, addressId, sealed);
	if (revealed.status !== 'ok' || !revealed.value) return null;
	const parsed = validateShippingAddress(JSON.parse(revealed.value));
	return parsed.ok ? parsed.value : null;
}
