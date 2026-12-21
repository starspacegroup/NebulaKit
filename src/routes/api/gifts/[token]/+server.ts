import { getPublicWishlist } from '@nebulakit/commerce';
import { apiJson } from '$lib/server/site-api';
import { failure } from '$lib/server/wishlist-api';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';

/**
 * GET /api/gifts/:token — public: what a buyer sees of a shared list (items, choices, what is still
 * wanted). No account, no address, nothing about the owner beyond what they chose to show.
 */
export const GET: RequestHandler = async ({ params, platform }) => {
	try {
		const db = (platform?.env as { DB?: D1Database } | undefined)?.DB;
		if (!db) return apiJson({ error: 'The site database is not available' }, 503);
		const wishlist = await getPublicWishlist(db, params.token);
		if (!wishlist) return apiJson({ error: 'Wishlist not found' }, 404);
		return apiJson({ wishlist });
	} catch (err) {
		return failure(err);
	}
};
