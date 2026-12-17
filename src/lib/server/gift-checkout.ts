/**
 * A gift purchase from a shared wishlist (docs/WISHLISTS.md).
 *
 * The buyer sends a share token, item ids, quantities, their own email and, if they like, a name
 * and a message. They send no address, and this file never puts one in anything that goes back to
 * them. The recipient's address is opened here, copied onto the order (`shipping_address`, the
 * column admin screens and fulfilment already treat as PII), and goes nowhere else: not into the
 * response, not to Stripe (the hosted-Checkout request carries no shipping data), not into a log.
 *
 * Prices, shipping and tax are the server's, from the catalog and the site's settings, exactly as
 * for a normal checkout (`priceCheckout`). The wishlist says which products and how many; it never
 * says what they cost.
 */
import type { D1Database } from '@cloudflare/workers-types';
import {
	claimForOrder,
	createOrder,
	giftTarget,
	manualPayments,
	setPaymentReference,
	stripePayments,
	HOLD_MINUTES,
	type CartLine,
	type GiftCheckoutInput,
	type Order
} from '@nebulakit/commerce';
import { priceCheckout } from '$lib/server/checkout-pricing';
import { resolveCheckout } from '$lib/server/checkout-mode';
import type { CommerceEnv } from '$lib/server/site-info';
import { ApiError, invalid } from '$lib/server/site-api';
import { openAddress } from '$lib/server/wishlist-api';

/** The only shape a buyer gets back. No address, no owner, no list contents. */
export interface GiftReceipt {
	order: {
		id: string;
		status: string;
		currency: string;
		subtotalCents: number;
		shippingCents: number;
		taxCents: number;
		totalCents: number;
	};
	payment: { provider: string; redirectUrl: string | null };
}

export function giftReceipt(
	order: Order,
	redirectUrl: string | null,
	provider: string
): GiftReceipt {
	return {
		order: {
			id: order.id,
			status: order.status,
			currency: order.currency,
			subtotalCents: order.subtotalCents,
			shippingCents: order.shippingCents,
			taxCents: order.taxCents,
			totalCents: order.totalCents
		},
		payment: { provider, redirectUrl }
	};
}

export async function giftCheckout(
	db: D1Database,
	platform: App.Platform | undefined,
	env: CommerceEnv,
	input: {
		token: string;
		body: GiftCheckoutInput;
		origin: string;
		requestCountry: string | null;
		/** For tests: the fetch Stripe calls go through. */
		fetchImpl?: typeof fetch;
	}
): Promise<GiftReceipt> {
	const target = await giftTarget(db, input.token);
	// An unknown token, a private list and a list with no address all look the same to a buyer.
	if (!target) throw new ApiError(404, 'This wishlist is not available');

	const lines: CartLine[] = [];
	for (const wanted of input.body.items) {
		const item = target.items.get(wanted.itemId);
		if (!item) throw invalid(['an item is not on this wishlist']);
		if (wanted.quantity > item.remaining) {
			throw new ApiError(
				409,
				item.remaining === 0
					? 'Someone already bought the last one of an item you chose.'
					: `Only ${item.remaining} of an item you chose ${item.remaining === 1 ? 'is' : 'are'} still wanted.`
			);
		}
		lines.push({ productId: item.productId, quantity: wanted.quantity, options: item.options });
	}

	// A list of digital items has no address; nothing ships. Otherwise the address must open.
	let address: Awaited<ReturnType<typeof openAddress>> = null;
	if (target.addressId !== null && target.sealed !== null) {
		address = await openAddress(platform, target.addressId, target.sealed);
		if (!address) throw new ApiError(404, 'This wishlist is not available');
	}

	const { cart } = await priceCheckout(db, env, {
		lines,
		requestCountry: input.requestCountry,
		shippingCountry: target.country ?? undefined
	});

	const config = await resolveCheckout(db, env);
	const provider =
		config.provider === 'stripe'
			? stripePayments(env.STRIPE_SECRET_KEY as string, input.fetchImpl)
			: manualPayments;
	const order = await createOrder(db, cart, {
		email: input.body.email,
		shippingAddress: address,
		paymentProvider: provider.name
	});

	const claimed = await claimForOrder(db, {
		orderId: order.id,
		wishlistId: target.wishlistId,
		claims: input.body.items.map((i) => ({ itemId: i.itemId, quantity: i.quantity })),
		fromName: input.body.fromName,
		message: input.body.message
	});
	if (!claimed) {
		throw new ApiError(409, 'Someone just bought one of these. Please look at the list again.');
	}

	const payment = await provider.createPayment(order, {
		successUrl: `${input.origin}/w/${input.token}?thanks=1`,
		cancelUrl: `${input.origin}/w/${input.token}`,
		expiresInMinutes: HOLD_MINUTES
	});
	await setPaymentReference(db, order.id, payment.reference);
	return giftReceipt(order, payment.redirectUrl, payment.provider);
}
