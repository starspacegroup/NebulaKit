import { redirect } from '@sveltejs/kit';
import { listWishlists } from '@nebulakit/commerce';
import { pastOrdersFor } from '$lib/server/past-orders';
import type { PageServerLoad } from './$types';

/** /wishlists — the signed-in user's lists. */
export const load: PageServerLoad = async ({ locals, platform, url }) => {
	if (!locals.user) throw redirect(302, `/auth/login?next=${encodeURIComponent(url.pathname)}`);
	const db = platform?.env?.DB;
	return {
		wishlists: db ? await listWishlists(db, locals.user.id) : [],
		pastOrders: db ? await pastOrdersFor(db, locals.user.id) : []
	};
};
