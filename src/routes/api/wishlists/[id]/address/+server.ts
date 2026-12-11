import { setWishlistAddress } from '@nebulakit/commerce';
import { apiJson, invalid, notFound } from '$lib/server/site-api';
import { readJson, userApi } from '$lib/server/wishlist-api';

/** PUT /api/wishlists/:id/address — `{ addressId }` (one of the caller's own) or `{ addressId: null }`. */
export const PUT = userApi(async ({ db, event, user }) => {
	const body = (await readJson(event)) as { addressId?: unknown } | null;
	const addressId = body?.addressId;
	if (addressId !== null && typeof addressId !== 'string') {
		throw invalid(['addressId must be an address id or null']);
	}
	if (!(await setWishlistAddress(db, user.id, event.params.id as string, addressId))) {
		throw notFound('Wishlist');
	}
	return apiJson({ ok: true });
});
