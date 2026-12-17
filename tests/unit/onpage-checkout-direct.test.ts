import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
	createProduct,
	getOrder,
	priceCart,
	getProduct,
	transitionOrder,
	type Order,
	type PricedCart,
	type StripeIntent,
	type StripeOnPage
} from '@nebulakit/commerce';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import {
	CheckoutClosedError,
	onPageCheckout,
	orderMatches,
	type OnPageInput
} from '../../src/lib/server/onpage-checkout';

const address = {
	name: 'Ada',
	line1: '1 Main St',
	city: 'Lewiston',
	postalCode: '04240',
	country: 'US'
};

async function setup() {
	const db = createSqliteD1();
	const p = await createProduct(db, {
		slug: 'tee',
		name: 'Tee',
		priceCents: 3000,
		type: 'physical'
	});
	const cartOf = (quantity: number): Promise<PricedCart> =>
		priceCart([{ productId: p.id, quantity }], (id) => getProduct(db, id), { shippingCents: 500 });
	return { db, p, cartOf };
}

/** A Stripe that keeps one intent per id and lets a test choose what it reports. */
function stubStripe(overrides: Partial<StripeIntent> = {}) {
	const calls: string[] = [];
	let n = 0;
	const intents = new Map<string, StripeIntent>();
	const stripe: StripeOnPage = {
		async createIntent(order) {
			calls.push('create');
			const i: StripeIntent = {
				id: `pi_${++n}`,
				status: 'requires_payment_method',
				amount: order.totalCents,
				currency: order.currency,
				clientSecret: `cs_${n}`,
				...overrides
			} as StripeIntent;
			intents.set(i.id, i);
			return i;
		},
		async retrieveIntent(id) {
			calls.push('retrieve');
			return { ...(intents.get(id) as StripeIntent), ...overrides };
		},
		async updateIntent(id, order) {
			calls.push('update');
			const i = { ...(intents.get(id) as StripeIntent), amount: order.totalCents };
			intents.set(id, i);
			return i;
		}
	};
	return { stripe, calls, intents };
}

describe('onPageCheckout', () => {
	it('creates once, then a repeat with the same cart changes nothing', async () => {
		const { db, cartOf } = await setup();
		const { stripe, calls } = stubStripe();
		const input: OnPageInput = {
			checkoutKey: 'k1',
			cart: await cartOf(1),
			email: 'a@x.test',
			shippingAddress: address,
			regional: null
		};
		const first = await onPageCheckout(db, stripe, input);
		expect(first.created).toBe(true);
		const again = await onPageCheckout(db, stripe, input);
		expect(again.created).toBe(false);
		expect(again.order.id).toBe(first.order.id);
		expect(calls).toEqual(['create', 'retrieve']);
		expect(orderMatches(again.order, input)).toBe(true);
	});

	it('reprices when the stripe amount has drifted, even if the cart is the same', async () => {
		const { db, cartOf } = await setup();
		const s = stubStripe();
		const input: OnPageInput = {
			checkoutKey: 'k2',
			cart: await cartOf(1),
			email: 'a@x.test',
			shippingAddress: address,
			regional: null
		};
		const first = await onPageCheckout(db, s.stripe, input);
		s.intents.set(first.order.paymentReference as string, {
			...(s.intents.get(first.order.paymentReference as string) as StripeIntent),
			amount: 1
		});
		await onPageCheckout(db, s.stripe, input);
		expect(s.calls).toContain('update');
	});

	it('closes a checkout whose order was cancelled or already paid, naming the reason', async () => {
		const { db, cartOf } = await setup();
		const { stripe } = stubStripe();
		const input: OnPageInput = {
			checkoutKey: 'k3',
			cart: await cartOf(1),
			email: 'a@x.test',
			shippingAddress: address,
			regional: null
		};
		const { order } = await onPageCheckout(db, stripe, input);
		await transitionOrder(db, order.id, 'cancelled');
		const err = await onPageCheckout(db, stripe, input).catch((e) => e);
		expect(err).toBeInstanceOf(CheckoutClosedError);
		expect(err).toMatchObject({ status: 409, orderStatus: 'cancelled' });
		expect(err.message).toMatch(/cancelled/);

		const other = { ...input, checkoutKey: 'k3b' };
		const o2 = await onPageCheckout(db, stripe, other);
		await transitionOrder(db, o2.order.id, 'paid');
		const paid = await onPageCheckout(db, stripe, other).catch((e) => e);
		expect(paid.message).toMatch(/already been paid/);
	});

	it('refuses a payment already succeeded, processing or canceled at Stripe', async () => {
		for (const [status, orderStatus] of [
			['succeeded', 'paid'],
			['processing', 'paid'],
			['canceled', 'cancelled']
		] as const) {
			const { db, cartOf } = await setup();
			const s = stubStripe();
			const input: OnPageInput = {
				checkoutKey: `k-${status}`,
				cart: await cartOf(1),
				email: 'a@x.test',
				shippingAddress: address,
				regional: null
			};
			await onPageCheckout(db, s.stripe, input);
			const err = await onPageCheckout(
				db,
				{
					...s.stripe,
					retrieveIntent: async (id) => ({ ...(s.intents.get(id) as StripeIntent), status })
				},
				input
			).catch((e) => e);
			expect(err).toBeInstanceOf(CheckoutClosedError);
			expect(err.orderStatus).toBe(orderStatus);
		}
	});

	it('refuses an order that is paid another way', async () => {
		const { db, cartOf } = await setup();
		const { stripe } = stubStripe();
		const input: OnPageInput = {
			checkoutKey: 'k4',
			cart: await cartOf(1),
			email: 'a@x.test',
			shippingAddress: address,
			regional: null
		};
		const { order } = await onPageCheckout(db, stripe, input);
		await db
			.prepare("UPDATE commerce_orders SET payment_provider = 'manual' WHERE id = ?")
			.bind(order.id)
			.run();
		const err = await onPageCheckout(db, stripe, input).catch((e) => e);
		expect(err.message).toMatch(/another way/);
	});

	it('answers a changed order that went stale while updating with a retry message', async () => {
		const { db, cartOf } = await setup();
		const s = stubStripe();
		const input: OnPageInput = {
			checkoutKey: 'k5',
			cart: await cartOf(1),
			email: 'a@x.test',
			shippingAddress: address,
			regional: null
		};
		const { order } = await onPageCheckout(db, s.stripe, input);
		// Another submit bumps the payment revision between Stripe's update and the reprice.
		const racing: StripeOnPage = {
			...s.stripe,
			updateIntent: async (id, o, rev) => {
				await db
					.prepare(
						'UPDATE commerce_orders SET payment_revision = payment_revision + 5 WHERE id = ?'
					)
					.bind(order.id)
					.run();
				return s.stripe.updateIntent(id, o, rev);
			}
		};
		const changed = { ...input, cart: await cartOf(2) };
		const err = await onPageCheckout(db, racing, changed).catch((e) => e);
		expect(err).toBeInstanceOf(CheckoutClosedError);
		expect(err.message).toMatch(/changed while/);
		expect((await getOrder(db, order.id))?.status).toBe('pending');
	});
});

describe('orderMatches', () => {
	const order = (): Order =>
		({
			email: 'a@x.test',
			shippingAddress: address,
			regional: null,
			currency: 'usd',
			subtotalCents: 100,
			shippingCents: 5,
			taxCents: 1,
			totalCents: 106,
			items: [{ productId: 'p', quantity: 2, unitPriceCents: 50, lineTotalCents: 100 }]
		}) as unknown as Order;
	const input = (): Omit<OnPageInput, 'checkoutKey'> => ({
		email: 'a@x.test',
		shippingAddress: address,
		regional: null,
		cart: {
			currency: 'usd',
			subtotalCents: 100,
			shippingCents: 5,
			taxCents: 1,
			totalCents: 106,
			lines: [{ product: { id: 'p' }, quantity: 2, unitPriceCents: 50, lineTotalCents: 100 }]
		} as unknown as PricedCart
	});

	it('matches an identical order', () => {
		expect(orderMatches(order(), input())).toBe(true);
	});

	it('any single changed money field makes it differ', () => {
		fc.assert(
			fc.property(
				fc.constantFrom('subtotalCents', 'shippingCents', 'taxCents', 'totalCents'),
				fc.integer({ min: 1, max: 1000 }),
				(field, delta) => {
					const i = input();
					(i.cart as unknown as Record<string, number>)[field] += delta;
					expect(orderMatches(order(), i)).toBe(false);
				}
			)
		);
	});

	it('differs on email, currency, address, line count and each line field', () => {
		const i1 = input();
		i1.email = 'b@x.test';
		const i2 = input();
		i2.cart.currency = 'eur';
		const i3 = input();
		i3.shippingAddress = null;
		const i4 = input();
		i4.cart.lines = [];
		const lineChanges: Array<Record<string, unknown>> = [
			{ quantity: 3 },
			{ unitPriceCents: 51 },
			{ lineTotalCents: 99 },
			{ product: { id: 'q' } }
		];
		for (const i of [i1, i2, i3, i4]) expect(orderMatches(order(), i)).toBe(false);
		for (const change of lineChanges) {
			const i = input();
			i.cart.lines = [{ ...i.cart.lines[0], ...change } as never];
			expect(orderMatches(order(), i)).toBe(false);
		}
	});

	it('compares regional pricing by rounded multiplier, base subtotal and countries', () => {
		const reg = { multiplier: 0.5, baseSubtotalCents: 200, countries: ['IN'] } as never;
		const o = { ...order(), regional: reg } as Order;
		const i = { ...input(), regional: { ...(reg as object) } as never };
		expect(orderMatches(o, i)).toBe(true);
		expect(
			orderMatches(o, { ...i, regional: { ...(reg as object), multiplier: 0.504 } as never })
		).toBe(true);
		expect(
			orderMatches(o, { ...i, regional: { ...(reg as object), multiplier: 0.6 } as never })
		).toBe(false);
		expect(
			orderMatches(o, { ...i, regional: { ...(reg as object), baseSubtotalCents: 1 } as never })
		).toBe(false);
		expect(
			orderMatches(o, { ...i, regional: { ...(reg as object), countries: ['BR'] } as never })
		).toBe(false);
		expect(orderMatches(o, { ...i, regional: null })).toBe(false);
		expect(orderMatches(order(), i)).toBe(false);
	});
});
