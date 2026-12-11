import { validateGiftCheckout } from '@nebulakit/commerce';
import { clientAddress } from '$lib/server/login-throttle';
import { CHECKOUT_LIMITS, hitLimits, pruneLimits } from '$lib/server/request-limit';
import { requestCountry } from '$lib/server/checkout-pricing';
import { giftCheckout } from '$lib/server/gift-checkout';
import { ApiError, apiJson, invalid, readJson } from '$lib/server/site-api';
import type { CommerceEnv } from '$lib/server/site-info';
import { failure } from '$lib/server/wishlist-api';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';


/**
 * POST /api/gifts/:token/checkout — public: buy from a shared list.
 *
 * Body: `{ email, items: [{ itemId, quantity }], fromName?, message? }`. There is no address field:
 * the server uses the list owner's, and the answer carries only order totals and where to pay.
 * Pays through Stripe's hosted page (or waits for a manual payment); the order is paid only by the
 * signed webhook. Limited per client address, like any checkout.
 */
export const POST: RequestHandler = async (event) => {
	try {
		const env = (event.platform?.env ?? {}) as CommerceEnv & { DB?: D1Database };
		const db = env.DB;
		if (!db) return apiJson({ error: 'The site database is not available' }, 503);
		const parsed = validateGiftCheckout(await readJson(event));
		if (!parsed.ok) throw invalid(parsed.errors);

		const limit = await hitLimits(db, CHECKOUT_LIMITS, clientAddress(event.request));
		if (!limit.allowed) {
			throw new ApiError(429, 'Too many orders from this connection. Please try again in a while.');
		}
		event.platform?.context?.waitUntil?.(pruneLimits(db));

		const receipt = await giftCheckout(db, event.platform, env, {
			token: event.params.token,
			body: parsed.value,
			origin: event.url.origin,
			requestCountry: requestCountry(event)
		});
		return apiJson(receipt, 201);
	} catch (err) {
		return failure(err);
	}
};
