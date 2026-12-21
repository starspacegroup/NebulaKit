import {
	deleteAddress,
	ownerSealedAddress,
	replaceAddress,
	validateShippingAddress
} from '@nebulakit/commerce';
import { apiJson, invalid, notFound } from '$lib/server/site-api';
import { openAddress, readJson, sealAddress, userApi } from '$lib/server/wishlist-api';

/** GET /api/wishlist-addresses/:id — the caller's own address, opened so they can edit it. */
export const GET = userApi(async ({ db, event, user }) => {
	const id = event.params.id as string;
	const sealed = await ownerSealedAddress(db, user.id, id);
	if (!sealed) throw notFound('Address');
	return apiJson({ address: await openAddress(event.platform, id, sealed) });
});

export const PUT = userApi(async ({ db, event, user }) => {
	const body = (await readJson(event)) as { label?: unknown; address?: unknown } | null;
	const address = validateShippingAddress(body?.address);
	if (!address.ok) throw invalid(address.errors);
	const label = typeof body?.label === 'string' ? body.label.trim().slice(0, 60) : '';
	const id = event.params.id as string;
	const sealed = await sealAddress(event.platform, id, address.value);
	if (!(await replaceAddress(db, user.id, id, { label, sealed, country: address.value.country }))) {
		throw notFound('Address');
	}
	return apiJson({ ok: true });
});

export const DELETE = userApi(async ({ db, event, user }) => {
	if (!(await deleteAddress(db, user.id, event.params.id as string))) throw notFound('Address');
	return apiJson({ ok: true });
});
