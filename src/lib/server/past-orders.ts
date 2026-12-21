/**
 * A signed-in user's earlier orders, for "make a wishlist from what I bought" (docs/WISHLISTS.md).
 *
 * Orders carry the email typed at checkout, not a user id, so the link between a person and an
 * order is that email. It only counts when the account's email is verified (`email_verified_at`):
 * otherwise anyone could sign up with someone else's address and read their order history.
 * Gift orders are left out; they were bought for somebody else.
 */
import type { D1Database } from '@cloudflare/workers-types';
import { getOrder, type CartLine } from '@nebulakit/commerce';

export interface PastOrder {
	id: string;
	ref: string;
	createdAt: string;
	items: Array<{ name: string; quantity: number; options: string }>;
}

const SETTLED = "('paid','fulfilling','shipped','delivered')";

async function verifiedEmail(db: D1Database, userId: string): Promise<string | null> {
	const row = await db
		.prepare('SELECT email, email_verified_at FROM users WHERE id = ?')
		.bind(userId)
		.first<{ email: string | null; email_verified_at: string | null }>();
	return row?.email && row.email_verified_at ? row.email.trim().toLowerCase() : null;
}

async function settledOrderIds(db: D1Database, email: string, limit: number): Promise<string[]> {
	const { results } = await db
		.prepare(
			`SELECT o.id FROM commerce_orders o
			 WHERE lower(o.email) = ? AND o.status IN ${SETTLED}
			   AND NOT EXISTS (SELECT 1 FROM wishlist_orders g WHERE g.order_id = o.id)
			 ORDER BY o.created_at DESC LIMIT ?`
		)
		.bind(email, limit)
		.all<{ id: string }>();
	return results.map((r) => r.id);
}

export async function pastOrdersFor(
	db: D1Database,
	userId: string,
	limit = 10
): Promise<PastOrder[]> {
	const email = await verifiedEmail(db, userId);
	if (!email) return [];
	const out: PastOrder[] = [];
	for (const id of await settledOrderIds(db, email, limit)) {
		const order = await getOrder(db, id);
		if (!order) continue;
		out.push({
			id: order.id,
			ref: order.id.slice(0, 8),
			createdAt: order.createdAt,
			items: order.items.map((i) => ({
				name: i.name,
				quantity: i.quantity,
				options: Object.entries(i.options ?? {})
					.map(([k, v]) => `${k}: ${v}`)
					.join(', ')
			}))
		});
	}
	return out;
}

/** The cart lines of one of the user's own past orders; null when it is not theirs. */
export async function linesFromPastOrder(
	db: D1Database,
	userId: string,
	orderId: string
): Promise<CartLine[] | null> {
	const email = await verifiedEmail(db, userId);
	if (!email) return null;
	if (!(await settledOrderIds(db, email, 200)).includes(orderId)) return null;
	const order = await getOrder(db, orderId);
	if (!order) return null;
	// A line whose product has since been deleted has no id to put on a list; it is skipped.
	return order.items.flatMap((i) =>
		i.productId
			? [
					{
						productId: i.productId,
						quantity: i.quantity,
						...(i.options && Object.keys(i.options).length ? { options: i.options } : {})
					}
				]
			: []
	);
}
