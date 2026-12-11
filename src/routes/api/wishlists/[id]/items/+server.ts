import { addItem, getProduct, productSlugFromLink, validateItemInput } from '@nebulakit/commerce';
import { apiJson, invalid, notFound } from '$lib/server/site-api';
import { readJson, userApi } from '$lib/server/wishlist-api';

/**
 * POST /api/wishlists/:id/items — `{ productId | productLink, quantity?, options?, note?, priority? }`.
 * `productLink` is a pasted link to a product page on this shop.
 */
export const POST = userApi(async ({ db, event, user }) => {
	let body = (await readJson(event)) as Record<string, unknown> | null;
	if (body && typeof body === 'object' && !body.productId && body.productLink !== undefined) {
		const slug = productSlugFromLink(body.productLink);
		const product = slug ? await getProduct(db, slug) : null;
		if (!product || !product.active) throw invalid(['productLink is not a product in this shop']);
		body = { ...body, productId: product.id };
	}
	const parsed = validateItemInput(body, false);
	if (!parsed.ok) throw invalid(parsed.errors);
	const id = await addItem(db, user.id, event.params.id as string, parsed.value);
	if (!id) throw notFound('Wishlist');
	return apiJson({ id }, 201);
});
