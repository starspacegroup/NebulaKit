import { addItem, validateItemInput } from '@nebulakit/commerce';
import { apiJson, invalid, notFound } from '$lib/server/site-api';
import { readJson, userApi } from '$lib/server/wishlist-api';

/** POST /api/wishlists/:id/items — `{ productId, quantity?, options?, note?, priority? }`. */
export const POST = userApi(async ({ db, event, user }) => {
	const parsed = validateItemInput(await readJson(event), false);
	if (!parsed.ok) throw invalid(parsed.errors);
	const id = await addItem(db, user.id, event.params.id as string, parsed.value);
	if (!id) throw notFound('Wishlist');
	return apiJson({ id }, 201);
});
