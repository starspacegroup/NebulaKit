/**
 * The emails an order triggers. Each is once-only per order (`email_log`).
 * Neither throws; a failed email never fails the order change that caused it.
 */
import { giftOwnerOf, type Order } from '@nebulakit/commerce';
import type { D1Database } from '@cloudflare/workers-types';
import { giftShipped, orderReceipt, orderShipped } from '$lib/emails/templates';
import { sendEmailAfterResponse, type SendResult } from '$lib/server/email';

/** Receipt, sent when an order becomes paid. `to` is Stripe's verified address when known. */
export function sendOrderReceipt(
	platform: App.Platform | undefined,
	order: Order,
	to: string | null = null
): Promise<SendResult> {
	const rendered = orderReceipt(order);
	return sendEmailAfterResponse(platform, {
		to: to ?? order.email,
		...rendered,
		template: 'order-receipt',
		relatedType: 'order',
		relatedId: order.id
	});
}

/**
 * Sent when an order is marked shipped. The fulfilment reference is shown as the tracking reference.
 *
 * A gift order is different: a carrier's tracking page can show the destination town, so the
 * buyer is told it shipped and nothing more, and the tracking reference goes to the person it is
 * being delivered to (`sendGiftShippedToOwner`).
 */
export function sendOrderShipped(
	platform: App.Platform | undefined,
	order: Order
): Promise<SendResult> {
	if (order.wishlistId) void sendGiftShippedToOwner(platform, order);
	const rendered = orderShipped(order, {
		reference: order.wishlistId ? null : order.fulfillmentReference
	});
	return sendEmailAfterResponse(platform, {
		to: order.email,
		...rendered,
		template: 'order-shipped',
		relatedType: 'order',
		relatedId: order.id
	});
}

/** Tell a wishlist's owner a gift is on its way, with the tracking reference. Never throws. */
export async function sendGiftShippedToOwner(
	platform: App.Platform | undefined,
	order: Order
): Promise<SendResult> {
	try {
		const db = platform?.env?.DB as D1Database | undefined;
		if (!db) return { ok: false, reason: 'not-configured' };
		const gift = await giftOwnerOf(db, order.id);
		if (!gift) return { ok: false, reason: 'not-configured' };
		const owner = await db
			.prepare('SELECT email FROM users WHERE id = ?')
			.bind(gift.ownerId)
			.first<{ email: string | null }>();
		if (!owner?.email) return { ok: false, reason: 'not-configured' };
		const rendered = giftShipped({
			listTitle: gift.title,
			fromName: gift.surprise ? null : gift.fromName,
			reference: order.fulfillmentReference
		});
		return sendEmailAfterResponse(platform, {
			to: owner.email,
			...rendered,
			template: 'gift-shipped',
			relatedType: 'order',
			relatedId: order.id
		});
	} catch (err) {
		console.error('gift shipped notice failed', err);
		return { ok: false, reason: 'not-configured' };
	}
}
