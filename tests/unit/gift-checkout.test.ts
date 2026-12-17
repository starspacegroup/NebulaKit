/**
 * The privacy rule of wishlists (docs/WISHLISTS.md): a gift buyer never sees the recipient's
 * address. This runs a real gift purchase against the real migrations with addresses made of
 * unusual, unique text, then looks for every part of the address in everything a buyer can read:
 * the checkout response, the public page, the status poll, the receipt and shipped emails, and the
 * body sent to Stripe. The address must be on the order (that is how it ships) and nowhere else.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { D1Database } from '@cloudflare/workers-types';
import {
	addItem,
	createProduct,
	giftTarget,
	createWishlist,
	getOrder,
	getOrderStatus,
	getOwnerWishlist,
	getPublicWishlist,
	saveAddress,
	setWishlistAddress,
	updateWishlist,
	type ShippingAddress
} from '@nebulakit/commerce';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { giftCheckout } from '../../src/lib/server/gift-checkout';
import { openAddress, sealAddress } from '../../src/lib/server/wishlist-api';
import { generateEncryptionKey } from '../../src/lib/server/secret-box';
import { giftShipped, orderReceipt, orderShipped } from '../../src/lib/emails/templates';
import { sendOrderShipped } from '../../src/lib/server/order-emails';

let OWNER = 'owner-1';
let db: D1Database;
let platform: App.Platform;
let tee: string;

beforeEach(async () => {
	OWNER = `owner-${crypto.randomUUID()}`;
	db = createSqliteD1([
		'0001_initial_schema.sql',
		'0016_commerce.sql',
		'0020_email_log.sql',
		'0022_commerce_settings.sql',
		'0034_commerce_checkout_attempts.sql',
		'0038_wishlists.sql'
	]);
	platform = {
		env: { DB: db, ENCRYPTION_KEY: generateEncryptionKey() }
	} as unknown as App.Platform;
	tee = (await createProduct(db, { slug: 'tee', name: 'Tee', priceCents: 2500 })).id;
});

/** Text that cannot appear by chance, with characters that break naive escaping. */
const unique = fc
	.string({ minLength: 3, maxLength: 12, unit: fc.constantFrom(...'abcXYZ019 -\'"<>&é字') })
	.map((s) => `Zq${s.trim() || 'k'}Qz`);

const addressArb: fc.Arbitrary<ShippingAddress> = fc.record({
	name: unique,
	line1: unique,
	line2: unique,
	city: unique,
	state: unique,
	postalCode: unique,
	country: fc.constantFrom('US', 'CA', 'GB', 'DE')
});

async function setup(address: ShippingAddress, surprise = true) {
	const listId = await createWishlist(db, OWNER, {
		title: 'Birthday',
		displayName: 'Ali',
		surprise
	});
	const itemId = (await addItem(db, OWNER, listId, {
		productId: tee,
		quantity: 3,
		options: { Size: 'M' }
	})) as string;
	const addressId = crypto.randomUUID();
	await saveAddress(db, OWNER, addressId, {
		label: 'Home',
		sealed: await sealAddress(platform, addressId, address),
		country: address.country
	});
	await setWishlistAddress(db, OWNER, listId, addressId);
	const token = (await getOwnerWishlist(db, OWNER, listId))!.shareToken;
	return { listId, itemId, addressId, token };
}

const parts = (a: ShippingAddress) =>
	[a.name, a.line1, a.line2, a.city, a.state, a.postalCode].filter(Boolean) as string[];

function expectNone(haystack: string, a: ShippingAddress, where: string) {
	for (const part of parts(a)) {
		expect(haystack.includes(part), `${where} contains "${part}"`).toBe(false);
		expect(haystack.includes(encodeURIComponent(part)), `${where} contains encoded "${part}"`).toBe(
			false
		);
	}
}

describe('a gift purchase never shows the buyer the address', () => {
	it('holds for any address, in every buyer-facing output', async () => {
		await fc.assert(
			fc.asyncProperty(addressArb, async (address) => {
				OWNER = `owner-${crypto.randomUUID()}`;
				const { itemId, token } = await setup(address);
				const stripeBodies: string[] = [];
				const fetchImpl = (async (_url: string, init?: RequestInit) => {
					stripeBodies.push(String(init?.body ?? ''));
					return new Response(
						JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.test/x' }),
						{ status: 200 }
					);
				}) as unknown as typeof fetch;

				const receipt = await giftCheckout(
					db,
					platform,
					{ STRIPE_SECRET_KEY: 'sk_test_x', CHECKOUT_MODE: 'hosted' } as never,
					{
						token,
						body: {
							email: 'buyer@example.com',
							items: [{ itemId, quantity: 2 }],
							fromName: 'Sam',
							message: 'Happy birthday'
						},
						origin: 'https://shop.test',
						requestCountry: 'US',
						fetchImpl
					}
				);

				const responseText = JSON.stringify(receipt);
				expectNone(responseText, address, 'checkout response');
				expect(Object.keys(receipt).sort()).toEqual(['order', 'payment']);
				expect(Object.keys(receipt.order).sort()).toEqual([
					'currency',
					'id',
					'shippingCents',
					'status',
					'subtotalCents',
					'taxCents',
					'totalCents'
				]);

				expect(stripeBodies).toHaveLength(1);
				expectNone(stripeBodies[0], address, 'Stripe request');
				expect(stripeBodies[0]).not.toMatch(/shipping_address|shipping\[/);

				const order = (await getOrder(db, receipt.order.id))!;
				// it ships: the address is on the order, the column fulfilment reads
				expect(order.shippingAddress).toEqual(address);
				expect(order.wishlistId).not.toBeNull();
				expect(order.items[0]).toMatchObject({ quantity: 2, options: { Size: 'M' } });

				expectNone(JSON.stringify(await getPublicWishlist(db, token)), address, 'public wishlist');
				expectNone(
					JSON.stringify({ status: await getOrderStatus(db, order.id) }),
					address,
					'status poll'
				);
				for (const mail of [
					orderReceipt(order),
					orderShipped(order, { reference: null }),
					giftShipped({ listTitle: 'Birthday', fromName: 'Sam', reference: 'TRACK1' })
				]) {
					expectNone(mail.subject + mail.html + mail.text, address, 'an email');
				}
			}),
			{ numRuns: 25 }
		);
	});

	it('sends the buyer a shipped notice without the tracking reference, and the owner the reference', async () => {
		const address = {
			name: 'Zq1Qz',
			line1: 'Zq2Qz',
			city: 'Zq3Qz',
			postalCode: 'Zq4Qz',
			country: 'US'
		};
		const { itemId, token } = await setup(address);
		await db
			.prepare('INSERT INTO users (id, email) VALUES (?, ?)')
			.bind(OWNER, 'owner@example.com')
			.run();
		const sent: Array<{ to: string; body: string }> = [];
		const sendingPlatform = {
			env: { ...platform.env, RESEND_API_KEY: 're_x', EMAIL_FROM: 'Shop <shop@example.com>' },
			context: { waitUntil() {} }
		} as unknown as App.Platform;
		const originalFetch = globalThis.fetch;
		globalThis.fetch = (async (_u: string, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body));
			sent.push({ to: Array.isArray(body.to) ? body.to[0] : body.to, body: JSON.stringify(body) });
			return new Response(JSON.stringify({ id: 'e1' }), { status: 200 });
		}) as typeof fetch;
		try {
			const receipt = await giftCheckout(db, platform, {} as never, {
				token,
				body: {
					email: 'buyer@example.com',
					items: [{ itemId, quantity: 1 }],
					fromName: null,
					message: ''
				},
				origin: 'https://shop.test',
				requestCountry: null
			});
			await db
				.prepare("UPDATE commerce_orders SET fulfillment_reference = 'TRACK-9' WHERE id = ?")
				.bind(receipt.order.id)
				.run();
			const order = (await getOrder(db, receipt.order.id))!;
			await sendOrderShipped(sendingPlatform, order);
			await new Promise((r) => setTimeout(r, 20));
		} finally {
			globalThis.fetch = originalFetch;
		}
		const toBuyer = sent.find((s) => s.to === 'buyer@example.com');
		const toOwner = sent.find((s) => s.to === 'owner@example.com');
		expect(toBuyer, 'buyer got a notice').toBeDefined();
		expect(toBuyer!.body).not.toContain('TRACK-9');
		expect(toOwner, 'owner got a notice').toBeDefined();
		expect(toOwner!.body).toContain('TRACK-9');
	});

	it('answers an unknown, private or addressless list the same way', async () => {
		const address = { name: 'a', line1: 'b', city: 'c', postalCode: 'd', country: 'US' };
		const { listId, itemId, token } = await setup(address);
		const call = (t: string) =>
			giftCheckout(db, platform, {} as never, {
				token: t,
				body: {
					email: 'b@example.com',
					items: [{ itemId, quantity: 1 }],
					fromName: null,
					message: ''
				},
				origin: 'https://shop.test',
				requestCountry: null
			}).then(
				() => 'ok',
				(e: Error & { status?: number }) => `${e.status}:${e.message}`
			);
		const unknown = await call('x'.repeat(24));
		await updateWishlist(db, OWNER, listId, { visibility: 'private' });
		const priv = await call(token);
		await updateWishlist(db, OWNER, listId, { visibility: 'link' });
		await setWishlistAddress(db, OWNER, listId, null);
		const none = await call(token);
		expect(new Set([unknown, priv, none]).size).toBe(1);
		expect(unknown).toMatch(/^404/);
	});

	it('refuses an item that is not on the list, more than is wanted, and a taken-out item', async () => {
		const address = { name: 'a', line1: 'b', city: 'c', postalCode: 'd', country: 'US' };
		const { itemId, token } = await setup(address);
		const buy = (items: Array<{ itemId: string; quantity: number }>) =>
			giftCheckout(db, platform, {} as never, {
				token,
				body: { email: 'b@example.com', items, fromName: null, message: '' },
				origin: 'https://shop.test',
				requestCountry: null
			});
		await expect(buy([{ itemId: 'not-there', quantity: 1 }])).rejects.toMatchObject({
			status: 422
		});
		await expect(buy([{ itemId, quantity: 4 }])).rejects.toMatchObject({ status: 409 });
		await buy([{ itemId, quantity: 3 }]);
		await expect(buy([{ itemId, quantity: 1 }])).rejects.toMatchObject({ status: 409 });
	});

	it('opens a sealed address only with its own record id', async () => {
		const address = { name: 'a', line1: 'b', city: 'c', postalCode: 'd', country: 'US' };
		const sealed = await sealAddress(platform, 'id-1', address);
		expect(sealed).not.toContain('"line1"');
		expect(await openAddress(platform, 'id-1', sealed)).toEqual(address);
		expect(await openAddress(platform, 'id-2', sealed)).toBeNull();
		expect(await openAddress(platform, 'id-1', 'garbage')).toBeNull();
	});
});

describe('digital gifts need no address', () => {
	const checkout = (token: string, itemId: string) =>
		giftCheckout(db, platform, {} as never, {
			token,
			body: {
				email: 'b@example.com',
				items: [{ itemId, quantity: 1 }],
				fromName: null,
				message: ''
			},
			origin: 'https://shop.test',
			requestCountry: 'US'
		});

	it('sells a list of only digital items with no address, and shows it can receive', async () => {
		const ebook = (
			await createProduct(db, { slug: 'ebook', name: 'Ebook', priceCents: 900, type: 'digital' })
		).id;
		const listId = await createWishlist(db, OWNER, { title: 'Reading' });
		const itemId = (await addItem(db, OWNER, listId, { productId: ebook, quantity: 1 })) as string;
		const token = (await getOwnerWishlist(db, OWNER, listId))!.shareToken;
		expect((await getPublicWishlist(db, token))?.canReceive).toBe(true);
		const receipt = await checkout(token, itemId);
		const order = (await getOrder(db, receipt.order.id))!;
		expect(order.shippingAddress).toBeNull();
		expect(order.wishlistId).not.toBeNull();
		expect(receipt.order.shippingCents).toBe(0);
	});

	it('still refuses a list with any physical item and no address', async () => {
		const ebook = (
			await createProduct(db, { slug: 'ebook', name: 'Ebook', priceCents: 900, type: 'digital' })
		).id;
		const listId = await createWishlist(db, OWNER, { title: 'Mixed' });
		await addItem(db, OWNER, listId, { productId: ebook });
		const itemId = (await addItem(db, OWNER, listId, { productId: tee })) as string;
		const token = (await getOwnerWishlist(db, OWNER, listId))!.shareToken;
		expect((await getPublicWishlist(db, token))?.canReceive).toBe(false);
		await expect(checkout(token, itemId)).rejects.toMatchObject({ status: 404 });
	});

	it('refuses an empty list with no address', async () => {
		const listId = await createWishlist(db, OWNER, { title: 'Empty' });
		const token = (await getOwnerWishlist(db, OWNER, listId))!.shareToken;
		expect((await getPublicWishlist(db, token))?.canReceive).toBe(false);
		expect(await giftTarget(db, token)).toBeNull();
	});
});
