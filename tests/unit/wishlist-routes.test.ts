import { beforeEach, describe, expect, it } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import { createProduct } from '@nebulakit/commerce';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { generateEncryptionKey } from '../../src/lib/server/secret-box';
import * as lists from '../../src/routes/api/wishlists/+server';
import * as one from '../../src/routes/api/wishlists/[id]/+server';
import * as items from '../../src/routes/api/wishlists/[id]/items/+server';
import * as item from '../../src/routes/api/wishlists/[id]/items/[itemId]/+server';
import * as listAddress from '../../src/routes/api/wishlists/[id]/address/+server';
import * as addresses from '../../src/routes/api/wishlist-addresses/+server';
import * as address from '../../src/routes/api/wishlist-addresses/[id]/+server';
import * as gift from '../../src/routes/api/gifts/[token]/+server';
import * as giftCheckoutRoute from '../../src/routes/api/gifts/[token]/checkout/+server';

let db: D1Database;
let platform: unknown;
let tee: string;

const ALICE = { id: 'alice', login: 'alice', email: 'a@example.com' };
const BOB = { id: 'bob', login: 'bob', email: 'b@example.com' };

beforeEach(async () => {
	db = createSqliteD1([
		'0016_commerce.sql',
		'0022_commerce_settings.sql',
		'0034_commerce_checkout_attempts.sql',
		'0036_request_limits.sql',
		'0038_wishlists.sql'
	]);
	platform = { env: { DB: db, ENCRYPTION_KEY: generateEncryptionKey() } };
	tee = (await createProduct(db, { slug: 'tee', name: 'Tee', priceCents: 2500 })).id;
});

function event(
	handler: unknown,
	user: unknown,
	method: string,
	body?: unknown,
	params: Record<string, string> = {},
	headers: Record<string, string> = {}
) {
	const request = new Request('https://shop.test/x', {
		method,
		headers: { 'content-type': 'application/json', ...headers },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return (handler as (e: unknown) => Promise<Response>)({
		request,
		params,
		platform,
		locals: { user },
		url: new URL('https://shop.test/x'),
		getClientAddress: () => '203.0.113.9'
	});
}

const json = async (r: Response) => ({ status: r.status, body: await r.json() });

const ADDRESS = {
	name: 'Ali Q',
	line1: '1 Main St',
	city: 'Town',
	postalCode: '04240',
	country: 'US'
};

async function aliceList() {
	const made = await json(
		await event(lists.POST, ALICE, 'POST', {
			title: 'Mine',
			lines: [{ productId: tee, quantity: 2 }]
		})
	);
	expect(made.status).toBe(201);
	return made.body.id as string;
}

describe('wishlist routes: who may call', () => {
	it('needs a signed-in user and, for writes, JSON', async () => {
		expect((await event(lists.GET, null, 'GET')).status).toBe(401);
		expect((await event(lists.POST, null, 'POST', { title: 'x' })).status).toBe(401);
		const formPost = await event(
			lists.POST,
			ALICE,
			'POST',
			{ title: 'x' },
			{},
			{ 'content-type': 'text/plain' }
		);
		expect(formPost.status).toBe(415);
		const noDb = await (lists.GET as (e: unknown) => Promise<Response>)({
			platform: { env: {} },
			locals: { user: ALICE },
			request: new Request('https://x.test')
		});
		expect(noDb.status).toBe(503);
	});

	it('rejects bad bodies with the reasons', async () => {
		const r = await json(await event(lists.POST, ALICE, 'POST', {}));
		expect(r.status).toBe(422);
		expect(r.body.details.length).toBeGreaterThan(0);
		const notJson = await (lists.POST as (e: unknown) => Promise<Response>)({
			request: new Request('https://x.test', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: '{nope'
			}),
			platform,
			locals: { user: ALICE }
		});
		expect(notJson.status).toBe(400);
	});
});

describe('wishlist routes: an owner manages a list', () => {
	it('makes a list from a cart, edits it, adds and edits items, and deletes it', async () => {
		const id = await aliceList();
		expect((await json(await event(lists.GET, ALICE, 'GET'))).body.wishlists).toHaveLength(1);
		let view = (await json(await event(one.GET, ALICE, 'GET', undefined, { id }))).body.wishlist;
		expect(view.items[0]).toMatchObject({ wanted: 2 });

		expect((await event(one.PATCH, ALICE, 'PATCH', { title: 'Renamed' }, { id })).status).toBe(200);
		expect((await event(one.PATCH, ALICE, 'PATCH', { visibility: 'bad' }, { id })).status).toBe(
			422
		);

		const added = await json(
			await event(items.POST, ALICE, 'POST', { productId: tee, options: { Size: 'L' } }, { id })
		);
		expect(added.status).toBe(201);
		expect((await event(items.POST, ALICE, 'POST', {}, { id })).status).toBe(422);
		expect((await event(items.POST, ALICE, 'POST', { productId: 'nope' }, { id })).status).toBe(
			404
		);
		const itemId = added.body.id;
		expect((await event(item.PATCH, ALICE, 'PATCH', { quantity: 4 }, { id, itemId })).status).toBe(
			200
		);
		expect((await event(item.PATCH, ALICE, 'PATCH', { quantity: 0 }, { id, itemId })).status).toBe(
			422
		);
		expect(
			(await event(item.PATCH, ALICE, 'PATCH', { quantity: 4 }, { id, itemId: 'zzz' })).status
		).toBe(404);
		expect((await event(item.DELETE, ALICE, 'DELETE', undefined, { id, itemId })).status).toBe(200);
		expect((await event(item.DELETE, ALICE, 'DELETE', undefined, { id, itemId })).status).toBe(404);

		view = (await json(await event(one.GET, ALICE, 'GET', undefined, { id }))).body.wishlist;
		expect(view.title).toBe('Renamed');
		expect((await event(one.DELETE, ALICE, 'DELETE', undefined, { id })).status).toBe(200);
		expect((await event(one.DELETE, ALICE, 'DELETE', undefined, { id })).status).toBe(404);
	});

	it("shows another user's list as missing on every route", async () => {
		const id = await aliceList();
		const itemId = (await json(await event(one.GET, ALICE, 'GET', undefined, { id }))).body.wishlist
			.items[0].id;
		const addr = await json(await event(addresses.POST, BOB, 'POST', { address: ADDRESS }));
		const attempts = [
			event(one.GET, BOB, 'GET', undefined, { id }),
			event(one.PATCH, BOB, 'PATCH', { title: 'x' }, { id }),
			event(one.DELETE, BOB, 'DELETE', undefined, { id }),
			event(items.POST, BOB, 'POST', { productId: tee }, { id }),
			event(item.PATCH, BOB, 'PATCH', { quantity: 5 }, { id, itemId }),
			event(item.DELETE, BOB, 'DELETE', undefined, { id, itemId }),
			event(listAddress.PUT, BOB, 'PUT', { addressId: addr.body.id }, { id })
		];
		for (const r of await Promise.all(attempts)) expect(r.status).toBe(404);
		expect(
			(await json(await event(one.GET, ALICE, 'GET', undefined, { id }))).body.wishlist.title
		).toBe('Mine');
	});
});

describe('wishlist routes: addresses', () => {
	it('stores an address sealed, lists only label and country, and opens it for its owner only', async () => {
		const made = await json(
			await event(addresses.POST, ALICE, 'POST', { label: 'Home', address: ADDRESS })
		);
		expect(made.status).toBe(201);
		const stored = await db
			.prepare('SELECT sealed, country FROM wishlist_addresses')
			.first<{ sealed: string; country: string }>();
		expect(stored?.sealed).not.toContain('Main St');
		expect(stored?.country).toBe('US');
		const listed = await json(await event(addresses.GET, ALICE, 'GET'));
		expect(JSON.stringify(listed.body)).not.toContain('Main St');
		expect(listed.body.addresses[0]).toMatchObject({ label: 'Home', country: 'US' });

		const id = made.body.id;
		expect(
			(await json(await event(address.GET, ALICE, 'GET', undefined, { id }))).body.address
		).toMatchObject(ADDRESS);
		expect((await event(address.GET, BOB, 'GET', undefined, { id })).status).toBe(404);
		expect((await event(address.PUT, BOB, 'PUT', { address: ADDRESS }, { id })).status).toBe(404);
		expect((await event(address.DELETE, BOB, 'DELETE', undefined, { id })).status).toBe(404);
		expect(
			(
				await event(
					address.PUT,
					ALICE,
					'PUT',
					{ label: 'Work', address: { ...ADDRESS, city: 'Elsewhere' } },
					{ id }
				)
			).status
		).toBe(200);
		expect(
			(await json(await event(address.GET, ALICE, 'GET', undefined, { id }))).body.address.city
		).toBe('Elsewhere');
		expect((await event(address.PUT, ALICE, 'PUT', { address: { name: '' } }, { id })).status).toBe(
			422
		);
		expect((await event(addresses.POST, ALICE, 'POST', { address: { name: '' } })).status).toBe(
			422
		);
		expect((await event(address.DELETE, ALICE, 'DELETE', undefined, { id })).status).toBe(200);
	});

	it('attaches to a list, can be cleared, and rejects a non-id', async () => {
		const id = await aliceList();
		const addr = (await json(await event(addresses.POST, ALICE, 'POST', { address: ADDRESS }))).body
			.id;
		expect((await event(listAddress.PUT, ALICE, 'PUT', { addressId: addr }, { id })).status).toBe(
			200
		);
		expect(
			(await json(await event(one.GET, ALICE, 'GET', undefined, { id }))).body.wishlist.addressId
		).toBe(addr);
		expect((await event(listAddress.PUT, ALICE, 'PUT', { addressId: null }, { id })).status).toBe(
			200
		);
		expect((await event(listAddress.PUT, ALICE, 'PUT', { addressId: 5 }, { id })).status).toBe(422);
		expect(
			(await event(listAddress.PUT, ALICE, 'PUT', { addressId: 'missing' }, { id })).status
		).toBe(404);
	});
});

describe('gift routes: anyone with the link', () => {
	async function shared() {
		const id = await aliceList();
		const addr = (await json(await event(addresses.POST, ALICE, 'POST', { address: ADDRESS }))).body
			.id;
		await event(listAddress.PUT, ALICE, 'PUT', { addressId: addr }, { id });
		const view = (await json(await event(one.GET, ALICE, 'GET', undefined, { id }))).body.wishlist;
		return { id, token: view.shareToken as string, itemId: view.items[0].id as string };
	}

	it('shows the list without any address, and 404s a bad token', async () => {
		const { token } = await shared();
		const view = await json(await event(gift.GET, null, 'GET', undefined, { token }));
		expect(view.status).toBe(200);
		expect(JSON.stringify(view.body)).not.toMatch(/Main St|Ali Q|04240|alice|sealed/);
		expect((await event(gift.GET, null, 'GET', undefined, { token: 'x'.repeat(24) })).status).toBe(
			404
		);
		const noDb = await (gift.GET as (e: unknown) => Promise<Response>)({
			params: { token },
			platform: { env: {} }
		});
		expect(noDb.status).toBe(503);
	});

	it('takes a purchase with no sign-in and returns no address', async () => {
		const { token, itemId } = await shared();
		const bought = await json(
			await event(
				giftCheckoutRoute.POST,
				null,
				'POST',
				{ email: 'buyer@example.com', items: [{ itemId, quantity: 1 }], fromName: 'Sam' },
				{ token }
			)
		);
		expect(bought.status).toBe(201);
		expect(JSON.stringify(bought.body)).not.toMatch(/Main St|Ali Q|04240/);
		expect(bought.body.order.status).toBe('pending');
		const after = await json(await event(gift.GET, null, 'GET', undefined, { token }));
		expect(after.body.wishlist.items[0].remaining).toBe(1);
		// the buyer cannot take more than is wanted
		const tooMany = await event(
			giftCheckoutRoute.POST,
			null,
			'POST',
			{ email: 'buyer@example.com', items: [{ itemId, quantity: 2 }] },
			{ token }
		);
		expect(tooMany.status).toBe(409);
		expect(
			(await event(giftCheckoutRoute.POST, null, 'POST', { email: 'bad' }, { token })).status
		).toBe(422);
		const noDb = await (giftCheckoutRoute.POST as (e: unknown) => Promise<Response>)({
			params: { token },
			platform: { env: {} },
			request: new Request('https://x.test', { method: 'POST' })
		});
		expect(noDb.status).toBe(503);
	});

	it('limits purchases per client address', async () => {
		const { token, itemId } = await shared();
		let last = 0;
		for (let i = 0; i < 11; i++) {
			const r = await event(
				giftCheckoutRoute.POST,
				null,
				'POST',
				{ email: 'buyer@example.com', items: [{ itemId, quantity: 1 }] },
				{ token }
			);
			last = r.status;
		}
		expect(last).toBe(429);
	});
});

describe('wishlist routes: adding by product link', () => {
	it('resolves a pasted shop link to the product, and refuses anything else', async () => {
		const id = await aliceList();
		const add = async (body: unknown) => json(await event(items.POST, ALICE, 'POST', body, { id }));
		expect((await add({ productLink: 'https://shop.test/shop/tee?utm=x' })).status).toBe(201);
		expect((await add({ productLink: '/shop/tee' })).status).toBe(201);
		const bad = await add({ productLink: 'https://shop.test/shop/nope' });
		expect(bad.status).toBe(422);
		expect((await add({ productLink: 'https://shop.test/about' })).status).toBe(422);
		const listed = await json(await event(one.GET, ALICE, 'GET', undefined, { id }));
		expect(
			listed.body.wishlist.items.filter(
				(i: { product: { slug: string } }) => i.product.slug === 'tee'
			).length
		).toBeGreaterThanOrEqual(2);
	});
});
