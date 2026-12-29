import { error, redirect } from '@sveltejs/kit';
import { getOwnerWishlist, listAddresses, listProducts } from '@nebulakit/commerce';
import type { PageServerLoad } from './$types';

/** /wishlists/[id] — manage one list. Another user's list is a 404. */
export const load: PageServerLoad = async ({ params, locals, platform, url }) => {
	if (!locals.user) throw redirect(302, `/auth/login?next=${encodeURIComponent(url.pathname)}`);
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The site database is not available');
	const wishlist = await getOwnerWishlist(db, locals.user.id, params.id);
	if (!wishlist) throw error(404, 'Wishlist not found');
	const products = (await listProducts(db, { limit: 500 })).map((p) => ({
		id: p.id,
		name: p.name
	}));
	return {
		wishlist,
		addresses: await listAddresses(db, locals.user.id),
		products,
		origin: url.origin
	};
};
