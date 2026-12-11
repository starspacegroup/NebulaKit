import {
	createWishlist,
	listWishlists,
	parseCartLines,
	validateWishlistInput
} from '@nebulakit/commerce';
import { apiJson, invalid } from '$lib/server/site-api';
import { readJson, userApi } from '$lib/server/wishlist-api';

/** GET /api/wishlists — the signed-in user's lists. */
export const GET = userApi(async ({ db, user }) => {
	return apiJson({ wishlists: await listWishlists(db, user.id) });
});

/**
 * POST /api/wishlists — `{ title, note?, displayName?, visibility?, showCountry?, surprise?,
 * lines?: [{ productId, quantity, options? }] }`. `lines` is how a cart becomes a list.
 */
export const POST = userApi(async ({ db, event, user }) => {
	const body = (await readJson(event)) as Record<string, unknown> | null;
	const parsed = validateWishlistInput(body, false);
	if (!parsed.ok) throw invalid(parsed.errors);
	const lines = body && 'lines' in body ? parseCartLines(body.lines) : [];
	const id = await createWishlist(db, user.id, parsed.value, lines);
	return apiJson({ id }, 201);
});
