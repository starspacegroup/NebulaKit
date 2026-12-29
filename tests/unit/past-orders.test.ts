import { beforeEach, describe, expect, it } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import {
	addItem,
	createOrder,
	createProduct,
	createWishlist,
	getOwnerWishlist,
	getProduct,
	priceCart,
	claimForOrder
} from '@nebulakit/commerce';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { linesFromPastOrder, pastOrdersFor } from '../../src/lib/server/past-orders';
import * as lists from '../../src/routes/api/wishlists/+server';
import { generateEncryptionKey } from '../../src/lib/server/secret-box';

let db: D1Database;
let tee: string;
let platform: unknown;

beforeEach(async () => {
	db = createSqliteD1([
		'0001_initial_schema.sql',
		'0016_commerce.sql',
		'0022_commerce_settings.sql',
		'0031_user_email_verified_last_login.sql',
		'0034_commerce_checkout_attempts.sql',
		'0038_wishlists.sql'
	]);
	platform = { env: { DB: db, ENCRYPTION_KEY: generateEncryptionKey() } };
	tee = (await createProduct(db, { slug: 'tee', name: 'Tee', priceCents: 2500 })).id;
	await db
		.prepare(
			"INSERT INTO users (id, email, email_verified_at) VALUES ('ver', 'Ver@Example.com', datetime('now'))"
		)
		.run();
	await db.prepare("INSERT INTO users (id, email) VALUES ('unver', 'unver@example.com')").run();
	await db
		.prepare(
			"INSERT INTO users (id, email, email_verified_at) VALUES ('other', 'other@example.com', datetime('now'))"
		)
		.run();
});

async function buy(
	email: string,
	status = 'paid',
	options: Record<string, string> = { Size: 'M' }
) {
	const cart = await priceCart([{ productId: tee, quantity: 2, options }], (id) =>
		getProduct(db, id)
	);
	const order = await createOrder(db, cart, {
		email,
		shippingAddress: null,
		paymentProvider: 'manual'
	});
	await db
		.prepare('UPDATE commerce_orders SET status = ? WHERE id = ?')
		.bind(status, order.id)
		.run();
	return order.id;
}

describe('past orders for a wishlist', () => {
	it('lists only settled orders for a verified email, case-insensitively', async () => {
		const mine = await buy('ver@example.com');
		await buy('ver@example.com', 'pending');
		await buy('ver@example.com', 'cancelled');
		await buy('someone@else.com');
		const found = await pastOrdersFor(db, 'ver');
		expect(found.map((o) => o.id)).toEqual([mine]);
		expect(found[0].items).toEqual([{ name: 'Tee', quantity: 2, options: 'Size: M' }]);
	});

	it('shows nothing for an unverified email, even with matching orders', async () => {
		await buy('unver@example.com');
		expect(await pastOrdersFor(db, 'unver')).toEqual([]);
		expect(await pastOrdersFor(db, 'nobody')).toEqual([]);
	});

	it('leaves gift orders out', async () => {
		const gift = await buy('ver@example.com');
		const listId = await createWishlist(db, 'other', { title: 'G' });
		const itemId = (await addItem(db, 'other', listId, { productId: tee, quantity: 5 })) as string;
		await claimForOrder(db, {
			orderId: gift,
			wishlistId: listId,
			claims: [{ itemId, quantity: 1 }],
			fromName: null,
			message: ''
		});
		expect(await pastOrdersFor(db, 'ver')).toEqual([]);
	});

	it("gives lines only for the user's own orders", async () => {
		const mine = await buy('ver@example.com');
		expect(await linesFromPastOrder(db, 'ver', mine)).toEqual([
			{ productId: tee, quantity: 2, options: { Size: 'M' } }
		]);
		expect(await linesFromPastOrder(db, 'other', mine)).toBeNull();
		expect(await linesFromPastOrder(db, 'unver', mine)).toBeNull();
		expect(await linesFromPastOrder(db, 'ver', 'nope')).toBeNull();
		const plain = await buy('ver@example.com', 'paid', {});
		expect(await linesFromPastOrder(db, 'ver', plain)).toEqual([{ productId: tee, quantity: 2 }]);
	});

	it("the route builds a list from an order and 404s someone else's", async () => {
		const mine = await buy('ver@example.com');
		const call = (user: unknown, orderId: string) =>
			(lists.POST as (e: unknown) => Promise<Response>)({
				request: new Request('https://shop.test/x', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ title: 'Again', fromOrderId: orderId })
				}),
				params: {},
				platform,
				locals: { user },
				url: new URL('https://shop.test/x'),
				getClientAddress: () => '203.0.113.9'
			});
		const ok = await call({ id: 'ver', login: 'ver', email: 'ver@example.com' }, mine);
		expect(ok.status).toBe(201);
		const id = ((await ok.json()) as { id: string }).id;
		const view = await getOwnerWishlist(db, 'ver', id);
		expect(view?.items[0]).toMatchObject({ wanted: 2, options: { Size: 'M' } });
		expect((await call({ id: 'other', login: 'o', email: 'other@example.com' }, mine)).status).toBe(
			404
		);
	});
});
