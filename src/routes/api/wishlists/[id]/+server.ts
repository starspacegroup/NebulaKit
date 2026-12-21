import {
	deleteWishlist,
	getOwnerWishlist,
	updateWishlist,
	validateWishlistInput
} from '@nebulakit/commerce';
import { apiJson, invalid, notFound } from '$lib/server/site-api';
import { readJson, userApi } from '$lib/server/wishlist-api';

/** GET /api/wishlists/:id — the owner's view. Surprise mode hides purchases and buyers here. */
export const GET = userApi(async ({ db, event, user }) => {
	const wishlist = await getOwnerWishlist(db, user.id, event.params.id as string);
	if (!wishlist) throw notFound('Wishlist');
	return apiJson({ wishlist });
});

/** PATCH /api/wishlists/:id — any of title, note, displayName, visibility, showCountry, surprise. */
export const PATCH = userApi(async ({ db, event, user }) => {
	const parsed = validateWishlistInput(await readJson(event), true);
	if (!parsed.ok) throw invalid(parsed.errors);
	if (!(await updateWishlist(db, user.id, event.params.id as string, parsed.value))) {
		throw notFound('Wishlist');
	}
	return apiJson({ ok: true });
});

export const DELETE = userApi(async ({ db, event, user }) => {
	if (!(await deleteWishlist(db, user.id, event.params.id as string))) throw notFound('Wishlist');
	return apiJson({ ok: true });
});
