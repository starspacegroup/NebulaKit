import { error } from '@sveltejs/kit';
import { getPublicWishlist } from '@nebulakit/commerce';
import type { PageServerLoad } from './$types';

/**
 * /w/[token] — a shared wishlist, for whoever holds the link. The token is the only credential, so
 * the page is never indexed and never sends the link on as a referrer. The load returns the public
 * shape only (`PublicWishlist`): no owner id, no address, nothing sealed.
 */
export const load: PageServerLoad = async ({ params, platform, setHeaders }) => {
	setHeaders({
		'X-Robots-Tag': 'noindex, nofollow',
		'Referrer-Policy': 'no-referrer',
		'Cache-Control': 'no-store'
	});
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The site database is not available');
	const wishlist = await getPublicWishlist(db, params.token);
	if (!wishlist) throw error(404, 'This wishlist is not available');
	return { token: params.token, wishlist };
};
