import { listAddresses, saveAddress, validateShippingAddress } from '@nebulakit/commerce';
import { apiJson, invalid } from '$lib/server/site-api';
import { readJson, sealAddress, userApi } from '$lib/server/wishlist-api';

/** GET /api/wishlist-addresses — the caller's saved addresses: label and country only. */
export const GET = userApi(async ({ db, user }) => {
	return apiJson({ addresses: await listAddresses(db, user.id) });
});

/** POST /api/wishlist-addresses — `{ label?, address: ShippingAddress }`. Sealed before it is stored. */
export const POST = userApi(async ({ db, event, user }) => {
	const body = (await readJson(event)) as { label?: unknown; address?: unknown } | null;
	const address = validateShippingAddress(body?.address);
	if (!address.ok) throw invalid(address.errors);
	const label = typeof body?.label === 'string' ? body.label.trim().slice(0, 60) : '';
	const id = crypto.randomUUID();
	const sealed = await sealAddress(event.platform, id, address.value);
	await saveAddress(db, user.id, id, { label, sealed, country: address.value.country });
	return apiJson({ id }, 201);
});
