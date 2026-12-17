import '../helpers/server-response';
import { describe, expect, it } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import { createOrder, createProduct, priceCart } from '@nebulakit/commerce';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { load } from '../../src/routes/admin/orders/[id]/+page.server';

const owner = { isOwner: true } as never;
const shopAdmin = { isAdmin: true, permissions: ['shop'] } as never;

const event = (db: D1Database | undefined, user: unknown, id: string, reveal = false) =>
	({
		locals: { user },
		params: { id },
		platform: db ? { env: { DB: db } } : undefined,
		cookies: { get: (n: string) => (reveal && n === 'pii_reveal' ? '1' : undefined) }
	}) as never;

async function digitalOrder(db: D1Database, opts: Record<string, unknown> = {}) {
	const book = await createProduct(db, {
		slug: `book-${crypto.randomUUID()}`,
		name: 'Book',
		priceCents: 1000,
		type: 'digital'
	});
	const cart = await priceCart([{ productId: book.id, quantity: 1 }], async () => book);
	return createOrder(db, cart, { email: 'pat@example.com', ...opts } as never);
}

describe('/admin/orders/[id] edges', () => {
	it('answers 503 without a database', async () => {
		await expect(load(event(undefined, shopAdmin, 'x'))).rejects.toMatchObject({ status: 503 });
	});

	it('shows an order with no address and no regional pricing as null blocks', async () => {
		const db = createSqliteD1();
		const order = await digitalOrder(db);
		const data = (await load(event(db, shopAdmin, order.id))) as any;
		expect(data.order).toMatchObject({
			address: null,
			regional: null,
			stripeUrl: null,
			digitalGiftTo: null,
			paymentReference: null
		});
		expect(data.order.ref).toBe(order.id.slice(0, 8));
	});

	it('reveals the full address and writes out regional pricing for the owner who asked', async () => {
		const db = createSqliteD1();
		const order = await digitalOrder(db, {
			shippingAddress: {
				name: 'Pat',
				line1: '1 A St',
				line2: 'Apt 2',
				city: 'Bangor',
				state: 'ME',
				postalCode: '04401',
				country: 'US'
			},
			regional: {
				multiplier: 0.7,
				countries: { request: 'IN', shipping: null },
				baseSubtotalCents: 1500
			}
		});
		const data = (await load(event(db, owner, order.id, true))) as any;
		expect(data.order.email).toBe('pat@example.com');
		expect(data.order.address).toEqual({
			name: 'Pat',
			lines: '1 A St, Apt 2, Bangor, ME, 04401',
			country: 'US'
		});
		expect(data.order.regional).toEqual({
			percent: 70,
			base: '$15.00',
			countries: 'request: IN, shipping: unknown'
		});
		// Without the cookie the same owner sees it masked.
		const masked = (await load(event(db, owner, order.id))) as any;
		expect(masked.order.email).not.toBe('pat@example.com');
		expect(masked.order.address.lines).not.toContain('Bangor');
	});

	it('names where a digital gift goes: the list owner, masked unless revealed', async () => {
		const db = createSqliteD1();
		await db
			.prepare("INSERT INTO users (id, email, name) VALUES ('own','owner@example.com','Owner')")
			.run();
		await db
			.prepare("INSERT INTO users (id, email, name) VALUES ('noemail',NULL,'NoMail')")
			.run()
			.catch(() => undefined);
		const gift = async (ownerId: string) => {
			const order = await digitalOrder(db);
			await db
				.prepare("INSERT INTO wishlists (id, owner_id, title, share_token) VALUES (?, ?, 'L', ?)")
				.bind(`wl-${ownerId}`, ownerId, `tok-${ownerId}`)
				.run();
			await db
				.prepare('INSERT INTO wishlist_orders (order_id, wishlist_id) VALUES (?, ?)')
				.bind(order.id, `wl-${ownerId}`)
				.run();
			return order;
		};
		const o = await gift('own');
		const shown = (await load(event(db, owner, o.id, true))) as any;
		expect(shown.order.digitalGiftTo).toBe('owner@example.com');
		const hidden = (await load(event(db, owner, o.id))) as any;
		expect(hidden.order.digitalGiftTo).not.toBe('owner@example.com');
		expect(hidden.order.digitalGiftTo).toBeTruthy();
		const orphan = await gift('noemail');
		const none = (await load(event(db, owner, orphan.id))) as any;
		expect(none.order.digitalGiftTo).toBeNull();
	});
});
