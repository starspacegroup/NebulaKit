import {
	createWishlist,
	listWishlists,
	parseCartLines,
	validateWishlistInput
} from '@nebulakit/commerce';
import { apiJson, invalid, notFound } from '$lib/server/site-api';
import { readJson, userApi } from '$lib/server/wishlist-api';
import { linesFromPastOrder } from '$lib/server/past-orders';

/** GET /api/wishlists — the signed-in user's lists. */
export const GET = userApi(async ({ db, user }) => {
	return apiJson({ wishlists: await listWishlists(db, user.id) });
});

/**
 * POST /api/wishlists — `{ title, note?, displayName?, visibility?, showCountry?, surprise?,
 * lines?: [{ productId, quantity, options? }], fromOrderId? }`. `lines` is how a cart becomes a
 * list; `fromOrderId` does the same from one of the user's own past orders (verified email only).
 */
export const POST = userApi(async ({ db, event, user }) => {
	const body = (await readJson(event)) as Record<string, unknown> | null;
	const parsed = validateWishlistInput(body, false);
	if (!parsed.ok) throw invalid(parsed.errors);
	let lines = body && 'lines' in body ? parseCartLines(body.lines) : [];
	if (body && typeof body.fromOrderId === 'string') {
		const fromOrder = await linesFromPastOrder(db, user.id, body.fromOrderId);
		if (!fromOrder) throw notFound('Order');
		lines = fromOrder;
	}
	const id = await createWishlist(db, user.id, parsed.value, lines);
	return apiJson({ id }, 201);
});
