import { beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { D1Database } from '@cloudflare/workers-types';
import {
	addItem,
	claimForOrder,
	countedUnits,
	createOrder,
	createProduct,
	createWishlist,
	deleteAddress,
	deleteWishlist,
	getOwnerWishlist,
	getPublicWishlist,
	giftTarget,
	HOLD_MINUTES,
	listAddresses,
	listWishlists,
	newShareToken,
	ORDER_STATUSES,
	ownerSealedAddress,
	parseCartLines,
	priceCart,
	removeItem,
	replaceAddress,
	saveAddress,
	setWishlistAddress,
	TAKEN_SQL,
	updateItem,
	updateWishlist,
	validateGiftCheckout,
	validateItemInput,
	validateWishlistInput,
	WishlistError,
	canClaim,
	remainingUnits,
	type OrderStatus,
	productSlugFromLink
} from '@nebulakit/commerce';
import { createSqliteD1 } from '../helpers/sqlite-d1';

let db: D1Database;
let tee: string;
let mug: string;

const ALICE = 'user-alice';
const BOB = 'user-bob';

beforeEach(async () => {
	db = createSqliteD1([
		'0016_commerce.sql',
		'0022_commerce_settings.sql',
		'0034_commerce_checkout_attempts.sql',
		'0038_wishlists.sql'
	]);
	tee = (await createProduct(db, { slug: 'tee', name: 'Tee', priceCents: 2500 })).id;
	mug = (await createProduct(db, { slug: 'mug', name: 'Mug', priceCents: 1200 })).id;
});

async function order(qty = 1, status: OrderStatus = 'pending') {
	const cart = await priceCart([{ productId: tee, quantity: qty }], (id) =>
		import('@nebulakit/commerce').then((m) => m.getProduct(db, id))
	);
	const made = await createOrder(db, cart, {
		email: 'buyer@example.com',
		shippingAddress: null,
		paymentProvider: 'manual'
	});
	if (status !== 'pending') {
		await db
			.prepare('UPDATE commerce_orders SET status = ? WHERE id = ?')
			.bind(status, made.id)
			.run();
	}
	return made.id;
}

async function listWithTee(wanted = 2) {
	const id = await createWishlist(db, ALICE, { title: 'Birthday' });
	const itemId = (await addItem(db, ALICE, id, { productId: tee, quantity: wanted })) as string;
	return { id, itemId };
}

async function withAddress(listId: string) {
	await saveAddress(db, ALICE, 'addr-1', { label: 'Home', sealed: 'v1.sealed', country: 'US' });
	await setWishlistAddress(db, ALICE, listId, 'addr-1');
}

describe('wishlists: lists and items', () => {
	it('creates a list from cart lines, merging duplicates and dropping unknown products', async () => {
		const id = await createWishlist(
			db,
			ALICE,
			{ title: 'From cart' },
			parseCartLines([
				{ productId: tee, quantity: 1, options: { size: 'M' } },
				{ productId: tee, quantity: 2, options: { size: 'M' } },
				{ productId: tee, quantity: 1, options: { size: 'L' } },
				{ productId: 'nope', quantity: 1 },
				{ productId: mug, quantity: 500 },
				'junk'
			])
		);
		const list = await getOwnerWishlist(db, ALICE, id);
		expect(list?.items.map((i) => [i.product.name, i.wanted, i.options])).toEqual([
			['Tee', 3, { size: 'M' }],
			['Tee', 1, { size: 'L' }],
			['Mug', 99, {}]
		]);
	});

	it('gives each list its own unguessable token', async () => {
		const a = await createWishlist(db, ALICE, { title: 'A' });
		const b = await createWishlist(db, ALICE, { title: 'B' });
		const [la, lb] = await Promise.all([a, b].map((i) => getOwnerWishlist(db, ALICE, i)));
		expect(la?.shareToken).toMatch(/^[A-Za-z0-9_-]{24}$/);
		expect(la?.shareToken).not.toBe(lb?.shareToken);
		expect(newShareToken()).toMatch(/^[A-Za-z0-9_-]{24}$/);
	});

	it('caps lists per user', async () => {
		for (let i = 0; i < 25; i++) await createWishlist(db, ALICE, { title: `L${i}` });
		await expect(createWishlist(db, ALICE, { title: 'one more' })).rejects.toBeInstanceOf(
			WishlistError
		);
		expect((await listWishlists(db, ALICE)).length).toBe(25);
	});

	it('updates settings, items and removes them', async () => {
		const { id, itemId } = await listWithTee();
		expect(
			await updateWishlist(db, ALICE, id, { title: 'New', showCountry: true, surprise: false })
		).toBe(true);
		expect(await updateWishlist(db, ALICE, id, {})).toBe(true);
		expect(
			await updateItem(db, ALICE, id, itemId, {
				quantity: 3,
				options: { Size: 'XL' },
				note: 'blue please',
				priority: 1
			})
		).toBe(true);
		expect(await updateItem(db, ALICE, id, itemId, {})).toBe(false);
		const list = await getOwnerWishlist(db, ALICE, id);
		expect(list).toMatchObject({ title: 'New', showCountry: true, surprise: false });
		expect(list?.items[0]).toMatchObject({
			wanted: 3,
			options: { Size: 'XL' },
			note: 'blue please',
			priority: 1
		});
		expect(await removeItem(db, ALICE, id, itemId)).toBe(true);
		expect((await getOwnerWishlist(db, ALICE, id))?.items).toEqual([]);
		expect(await deleteWishlist(db, ALICE, id)).toBe(true);
		expect(await getOwnerWishlist(db, ALICE, id)).toBeNull();
	});

	it('refuses an unknown product', async () => {
		const id = await createWishlist(db, ALICE, { title: 'X' });
		await expect(addItem(db, ALICE, id, { productId: 'nope' })).rejects.toMatchObject({
			status: 404
		});
	});

	it('orders most wanted first', async () => {
		const id = await createWishlist(db, ALICE, { title: 'X' });
		await addItem(db, ALICE, id, { productId: tee });
		await addItem(db, ALICE, id, { productId: mug, priority: 1 });
		expect((await getOwnerWishlist(db, ALICE, id))?.items.map((i) => i.product.name)).toEqual([
			'Mug',
			'Tee'
		]);
	});
});

describe('wishlists: only the owner can touch a list or an address', () => {
	it("treats another user's list as missing everywhere", async () => {
		const { id, itemId } = await listWithTee();
		await saveAddress(db, BOB, 'bob-addr', { label: '', sealed: 'v1.bob', country: 'CA' });
		expect(await getOwnerWishlist(db, BOB, id)).toBeNull();
		expect(await updateWishlist(db, BOB, id, { title: 'mine now' })).toBe(false);
		expect(await deleteWishlist(db, BOB, id)).toBe(false);
		expect(await addItem(db, BOB, id, { productId: mug })).toBeNull();
		expect(await updateItem(db, BOB, id, itemId, { quantity: 9 })).toBe(false);
		expect(await removeItem(db, BOB, id, itemId)).toBe(false);
		expect(await setWishlistAddress(db, BOB, id, 'bob-addr')).toBe(false);
		expect((await getOwnerWishlist(db, ALICE, id))?.title).toBe('Birthday');
		expect((await getOwnerWishlist(db, ALICE, id))?.items[0].wanted).toBe(2);
	});

	it("cannot point a list at somebody else's address, and cannot read, change or delete it", async () => {
		const { id } = await listWithTee();
		await saveAddress(db, BOB, 'bob-addr', { label: 'Bob', sealed: 'v1.bob', country: 'CA' });
		await expect(setWishlistAddress(db, ALICE, id, 'bob-addr')).rejects.toMatchObject({
			status: 404
		});
		expect(await ownerSealedAddress(db, ALICE, 'bob-addr')).toBeNull();
		expect(
			await replaceAddress(db, ALICE, 'bob-addr', { label: 'x', sealed: 'v1.x', country: 'US' })
		).toBe(false);
		expect(await deleteAddress(db, ALICE, 'bob-addr')).toBe(false);
		expect(await listAddresses(db, ALICE)).toEqual([]);
		expect(await ownerSealedAddress(db, BOB, 'bob-addr')).toBe('v1.bob');
	});

	it('keeps up to ten addresses and lists labels and countries only', async () => {
		for (let i = 0; i < 10; i++) {
			await saveAddress(db, ALICE, `a${i}`, { label: `L${i}`, sealed: 'v1.s', country: 'US' });
		}
		await expect(
			saveAddress(db, ALICE, 'a10', { label: '', sealed: 'v1.s', country: 'US' })
		).rejects.toMatchObject({ status: 409 });
		const listed = await listAddresses(db, ALICE);
		expect(Object.keys(listed[0]).sort()).toEqual(['country', 'id', 'label']);
		expect(
			await replaceAddress(db, ALICE, 'a0', { label: 'Home', sealed: 'v1.t', country: 'CA' })
		).toBe(true);
		expect(await deleteAddress(db, ALICE, 'a0')).toBe(true);
	});

	it('clears a list address when the address is deleted', async () => {
		const { id } = await listWithTee();
		await withAddress(id);
		await deleteAddress(db, ALICE, 'addr-1');
		expect((await getOwnerWishlist(db, ALICE, id))?.addressId).toBeNull();
		expect(
			(await getPublicWishlist(db, (await getOwnerWishlist(db, ALICE, id))!.shareToken))?.canReceive
		).toBe(false);
	});
});

describe('wishlists: what the link shows', () => {
	it('shows items and choices, and nothing about the owner or the address', async () => {
		const { id, itemId } = await listWithTee();
		await withAddress(id);
		await updateItem(db, ALICE, id, itemId, { options: { Size: 'M' } });
		await updateWishlist(db, ALICE, id, { displayName: 'Ali' });
		const token = (await getOwnerWishlist(db, ALICE, id))!.shareToken;
		const view = await getPublicWishlist(db, token);
		expect(view).toMatchObject({
			title: 'Birthday',
			ownerName: 'Ali',
			country: null,
			canReceive: true
		});
		expect(view?.items[0]).toMatchObject({ options: { Size: 'M' }, wanted: 2, remaining: 2 });
		const text = JSON.stringify(view);
		for (const secret of [
			ALICE,
			'addr-1',
			'v1.sealed',
			'sealed',
			'ownerId',
			'owner_id',
			'addressId'
		])
			expect(text).not.toContain(secret);
	});

	it('shows the country only when the owner opts in, and no name when none was given', async () => {
		const { id } = await listWithTee();
		await withAddress(id);
		const token = (await getOwnerWishlist(db, ALICE, id))!.shareToken;
		expect((await getPublicWishlist(db, token))?.ownerName).toBeNull();
		await updateWishlist(db, ALICE, id, { showCountry: true });
		expect((await getPublicWishlist(db, token))?.country).toBe('US');
	});

	it('is not there for a private list, an unknown token or a malformed one', async () => {
		const { id } = await listWithTee();
		const token = (await getOwnerWishlist(db, ALICE, id))!.shareToken;
		await updateWishlist(db, ALICE, id, { visibility: 'private' });
		expect(await getPublicWishlist(db, token)).toBeNull();
		expect(await giftTarget(db, token)).toBeNull();
		expect(await getPublicWishlist(db, 'x'.repeat(24))).toBeNull();
		expect(await getPublicWishlist(db, "' OR 1=1 --")).toBeNull();
	});

	it('hides what was bought from the owner in surprise mode, and from buyers always', async () => {
		const { id, itemId } = await listWithTee(2);
		await withAddress(id);
		const token = (await getOwnerWishlist(db, ALICE, id))!.shareToken;
		const orderId = await order(1, 'paid');
		const target = (await giftTarget(db, token))!;
		expect(
			await claimForOrder(db, {
				orderId,
				wishlistId: id,
				claims: [{ itemId, quantity: 1 }],
				fromName: 'Sam',
				message: 'Enjoy'
			})
		).toBe(true);
		expect(target.items.get(itemId)?.remaining).toBe(2);

		const surprise = (await getOwnerWishlist(db, ALICE, id))!;
		expect(surprise.surprise).toBe(true);
		expect(surprise.items[0].purchased).toBeNull();
		expect(surprise.gifts).toEqual([]);
		expect(JSON.stringify(surprise)).not.toContain('Sam');

		const pub = await getPublicWishlist(db, token);
		expect(pub?.items[0].remaining).toBe(1);
		expect(JSON.stringify(pub)).not.toContain('Sam');

		await updateWishlist(db, ALICE, id, { surprise: false });
		const open = (await getOwnerWishlist(db, ALICE, id))!;
		expect(open.items[0].purchased).toBe(1);
		expect(open.gifts).toMatchObject([{ fromName: 'Sam', message: 'Enjoy', status: 'paid' }]);
	});
});

describe('wishlists: claiming units', () => {
	it('lets two buyers race for the last unit and only one wins', async () => {
		const { id, itemId } = await listWithTee(1);
		const first = await order(1);
		const second = await order(1);
		const claim = (orderId: string) =>
			claimForOrder(db, {
				orderId,
				wishlistId: id,
				claims: [{ itemId, quantity: 1 }],
				fromName: null,
				message: ''
			});
		const results = await Promise.all([claim(first), claim(second)]);
		expect(results.filter(Boolean)).toHaveLength(1);
		const statuses = await Promise.all(
			[first, second].map(
				async (o) =>
					(await db
						.prepare('SELECT status FROM commerce_orders WHERE id = ?')
						.bind(o)
						.first<{ status: string }>())!.status
			)
		);
		expect(statuses.sort()).toEqual(['cancelled', 'pending']);
	});

	it('refuses more than is wanted and rolls the whole order back', async () => {
		const { id, itemId } = await listWithTee(2);
		const other = (await addItem(db, ALICE, id, { productId: mug, quantity: 1 })) as string;
		const orderId = await order(1);
		const ok = await claimForOrder(db, {
			orderId,
			wishlistId: id,
			claims: [
				{ itemId, quantity: 1 },
				{ itemId: other, quantity: 5 }
			],
			fromName: null,
			message: ''
		});
		expect(ok).toBe(false);
		const o = await db
			.prepare('SELECT status FROM commerce_orders WHERE id = ?')
			.bind(orderId)
			.first<{ status: string }>();
		expect(o?.status).toBe('cancelled');
		// the cancelled order holds nothing, so the unit it had claimed is free again
		expect(
			(
				await getPublicWishlist(db, (await getOwnerWishlist(db, ALICE, id))!.shareToken)
			)?.items.every((i) => i.remaining === i.wanted)
		).toBe(true);
	});

	it('refuses an item from another list', async () => {
		const { id } = await listWithTee(1);
		const otherList = await createWishlist(db, BOB, { title: 'Bob' });
		const bobItem = (await addItem(db, BOB, otherList, { productId: tee })) as string;
		const orderId = await order(1);
		expect(
			await claimForOrder(db, {
				orderId,
				wishlistId: id,
				claims: [{ itemId: bobItem, quantity: 1 }],
				fromName: null,
				message: ''
			})
		).toBe(false);
	});

	it('releases a pending hold after the hold time, and a paid order never lapses', async () => {
		const { id, itemId } = await listWithTee(1);
		const pending = await order(1);
		await claimForOrder(db, {
			orderId: pending,
			wishlistId: id,
			claims: [{ itemId, quantity: 1 }],
			fromName: null,
			message: ''
		});
		const token = (await getOwnerWishlist(db, ALICE, id))!.shareToken;
		expect((await getPublicWishlist(db, token))?.items[0].remaining).toBe(0);
		await db
			.prepare(
				`UPDATE commerce_orders SET created_at = datetime('now', '-${HOLD_MINUTES + 1} minutes') WHERE id = ?`
			)
			.bind(pending)
			.run();
		expect((await getPublicWishlist(db, token))?.items[0].remaining).toBe(1);

		const paid = await order(1, 'paid');
		await claimForOrder(db, {
			orderId: paid,
			wishlistId: id,
			claims: [{ itemId, quantity: 1 }],
			fromName: null,
			message: ''
		});
		await db
			.prepare(`UPDATE commerce_orders SET created_at = datetime('now', '-3 days') WHERE id = ?`)
			.bind(paid)
			.run();
		expect((await getPublicWishlist(db, token))?.items[0].remaining).toBe(0);
	});

	it('counts the same units in SQL as the proved core does, for every status and age', async () => {
		const { id, itemId } = await listWithTee(99);
		let n = 0;
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom(...ORDER_STATUSES),
				fc.integer({ min: 0, max: 90 }),
				fc.integer({ min: 1, max: 5 }),
				async (status, age, qty) => {
					n++;
					await db.prepare('DELETE FROM wishlist_claims').run();
					const orderId = await order(1, status);
					await db
						.prepare(`UPDATE commerce_orders SET created_at = datetime('now', ?) WHERE id = ?`)
						.bind(`-${age} minutes`, orderId)
						.run();
					await db
						.prepare('INSERT INTO wishlist_claims (order_id, item_id, quantity) VALUES (?, ?, ?)')
						.bind(orderId, itemId, qty)
						.run();
					const row = await db
						.prepare(`SELECT ${TAKEN_SQL} AS taken FROM wishlist_items i WHERE i.id = ?`)
						.bind(itemId)
						.first<{ taken: number }>();
					expect(Number(row?.taken)).toBe(countedUnits(status, age, qty));
				}
			),
			{ numRuns: 40 }
		);
		expect(n).toBeGreaterThan(0);
	});
});

describe('gift core (proved in dafny/GiftCore.dfy)', () => {
	it('never oversells and never goes negative', () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 0, max: 99 }),
				fc.array(fc.integer({ min: -3, max: 120 }), { maxLength: 30 }),
				(wanted, claims) => {
					let taken = 0;
					for (const want of claims) if (canClaim(wanted, taken, want)) taken += want;
					expect(taken).toBeLessThanOrEqual(wanted);
					expect(remainingUnits(wanted, taken)).toBe(wanted - taken);
				}
			)
		);
		expect(remainingUnits(2, 5)).toBe(0);
	});

	it('a cancelled order holds nothing and a paid one holds everything', () => {
		expect(countedUnits('cancelled', 0, 3)).toBe(0);
		expect(countedUnits('paid', 9999, 3)).toBe(3);
		expect(countedUnits('pending', HOLD_MINUTES - 1, 3)).toBe(3);
		expect(countedUnits('pending', HOLD_MINUTES, 3)).toBe(0);
	});
});

describe('wishlists: input validation', () => {
	it('checks list input', () => {
		expect(validateWishlistInput({ title: 'x' }, false).ok).toBe(true);
		expect(validateWishlistInput({}, false).ok).toBe(false);
		expect(validateWishlistInput({}, true).ok).toBe(true);
		expect(validateWishlistInput(null, true).ok).toBe(false);
		expect(validateWishlistInput({ title: 'x'.repeat(81) }, true).ok).toBe(false);
		expect(validateWishlistInput({ visibility: 'public' }, true).ok).toBe(false);
		expect(validateWishlistInput({ surprise: 'yes' }, true).ok).toBe(false);
		expect(validateWishlistInput({ note: 5 }, true).ok).toBe(false);
		expect(
			validateWishlistInput(
				{
					title: 'T',
					note: 'n',
					displayName: 'd',
					visibility: 'private',
					showCountry: true,
					surprise: false
				},
				false
			)
		).toMatchObject({ ok: true });
	});

	it('checks item input', () => {
		expect(validateItemInput({ productId: 'p' }, false).ok).toBe(true);
		expect(validateItemInput({}, false).ok).toBe(false);
		expect(validateItemInput({}, true).ok).toBe(true);
		expect(validateItemInput([], true).ok).toBe(false);
		expect(validateItemInput({ productId: 'p', quantity: 0 }, false).ok).toBe(false);
		expect(validateItemInput({ productId: 'p', quantity: 100 }, false).ok).toBe(false);
		expect(validateItemInput({ productId: 'p', priority: 2 }, false).ok).toBe(false);
		expect(validateItemInput({ productId: 'p', note: 'x'.repeat(301) }, false).ok).toBe(false);
		const ok = validateItemInput(
			{ productId: 'p', quantity: 2, options: { a: 'b', c: 3, '': 'x' }, note: 'n', priority: 1 },
			false
		);
		expect(ok).toMatchObject({
			ok: true,
			value: { quantity: 2, options: { a: 'b' }, priority: 1 }
		});
	});

	it('checks a gift checkout body', () => {
		const good = {
			email: 'A@B.co',
			items: [{ itemId: 'i', quantity: 2 }],
			fromName: 'Sam',
			message: 'hi'
		};
		expect(validateGiftCheckout(good)).toMatchObject({
			ok: true,
			value: { email: 'a@b.co', fromName: 'Sam' }
		});
		expect(validateGiftCheckout({ ...good, fromName: null })).toMatchObject({
			ok: true,
			value: { fromName: null }
		});
		expect(validateGiftCheckout(null).ok).toBe(false);
		expect(validateGiftCheckout({ ...good, email: 'nope' }).ok).toBe(false);
		expect(validateGiftCheckout({ ...good, items: [] }).ok).toBe(false);
		expect(validateGiftCheckout({ ...good, items: Array(51).fill(good.items[0]) }).ok).toBe(false);
		expect(validateGiftCheckout({ ...good, items: [{ itemId: 'i', quantity: 0 }] }).ok).toBe(false);
		expect(validateGiftCheckout({ ...good, items: [good.items[0], good.items[0]] }).ok).toBe(false);
		expect(validateGiftCheckout({ ...good, fromName: 'x'.repeat(61) }).ok).toBe(false);
		expect(validateGiftCheckout({ ...good, message: 'x'.repeat(501) }).ok).toBe(false);
	});

	it('reads cart lines leniently', () => {
		expect(parseCartLines('nope')).toEqual([]);
		expect(parseCartLines([{ productId: 'p', quantity: 'many' }])).toEqual([
			{ productId: 'p', quantity: 1, options: {} }
		]);
		expect(parseCartLines([{ productId: 'p', quantity: 1000 }])[0].quantity).toBe(99);
	});
});

describe('productSlugFromLink', () => {
	const slug = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,40}$/);
	it('finds the slug in any shop link shape', () => {
		fc.assert(
			fc.property(
				slug,
				fc.constantFrom('https://a.test', 'http://b.example:8080', ''),
				(s, origin) => {
					expect(productSlugFromLink(`${origin}/shop/${s}`)).toBe(s);
					expect(productSlugFromLink(`${origin}/shop/${s}?x=1#top`)).toBe(s);
				}
			)
		);
	});
	it('refuses everything that is not one product page', () => {
		for (const bad of [
			'',
			'  ',
			'https://a.test/',
			'https://a.test/shop',
			'https://a.test/shop/a/b',
			'/cart',
			'/shop/%E0%A4%A',
			'/shop/a b',
			5,
			null
		]) {
			expect(productSlugFromLink(bad)).toBeNull();
		}
		expect(productSlugFromLink('x'.repeat(501))).toBeNull();
	});
});
