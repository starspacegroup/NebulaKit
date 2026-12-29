import { removeItem, updateItem, validateItemInput } from '@nebulakit/commerce';
import { apiJson, invalid, notFound } from '$lib/server/site-api';
import { readJson, userApi } from '$lib/server/wishlist-api';

/** PATCH /api/wishlists/:id/items/:itemId — any of quantity, options, note, priority. */
export const PATCH = userApi(async ({ db, event, user }) => {
	const parsed = validateItemInput(await readJson(event), true);
	if (!parsed.ok) throw invalid(parsed.errors);
	const { id, itemId } = event.params as { id: string; itemId: string };
	if (!(await updateItem(db, user.id, id, itemId, parsed.value))) throw notFound('Item');
	return apiJson({ ok: true });
});

export const DELETE = userApi(async ({ db, event, user }) => {
	const { id, itemId } = event.params as { id: string; itemId: string };
	if (!(await removeItem(db, user.id, id, itemId))) throw notFound('Item');
	return apiJson({ ok: true });
});
