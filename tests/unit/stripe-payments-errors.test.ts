import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
	PaymentInProgressError,
	PaymentProviderError,
	stripePayments,
	verifyStripeSignature,
	type Order
} from '@nebulakit/commerce';

const order = (over: Partial<Order> = {}): Order =>
	({
		id: 'abcdef12-0000',
		email: 'a@x.test',
		currency: 'usd',
		subtotalCents: 1000,
		shippingCents: 0,
		taxCents: 0,
		totalCents: 1000,
		items: [{ name: 'Tee', quantity: 1, unitPriceCents: 1000 }],
		...over
	}) as unknown as Order;

const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function scripted(...responses: Response[]) {
	const calls: Array<{ url: string; init?: RequestInit }> = [];
	const queue = [...responses];
	const fetchImpl = (async (url: string, init?: RequestInit) => {
		calls.push({ url, init });
		return queue.shift() ?? json(500, {});
	}) as unknown as typeof fetch;
	return { fetchImpl, calls };
}

const goodIntent = {
	id: 'pi_1',
	status: 'requires_payment_method',
	client_secret: 'cs',
	amount: 1000,
	currency: 'usd'
};

describe('stripePayments failure handling', () => {
	it('needs a secret key', () => {
		expect(() => stripePayments('')).toThrow(/secret key/);
	});

	it('refuses to charge an amount that cannot be charged by card', async () => {
		const { fetchImpl, calls } = scripted();
		const stripe = stripePayments('sk', fetchImpl);
		for (const totalCents of [0, -5, 1.5]) {
			await expect(stripe.createIntent(order({ totalCents }))).rejects.toBeInstanceOf(
				PaymentProviderError
			);
		}
		expect(calls).toEqual([]);
	});

	it('maps an unexpected-state refusal to "already being made", and other failures to a provider error', async () => {
		for (const status of [400, 409]) {
			const stripe = stripePayments(
				'sk',
				scripted(json(status, { error: { code: 'payment_intent_unexpected_state' } })).fetchImpl
			);
			await expect(stripe.updateIntent('pi_1', order(), 2)).rejects.toBeInstanceOf(
				PaymentInProgressError
			);
		}
		for (const res of [
			json(400, { error: { code: 'something_else' } }),
			new Response('not json', { status: 400 }),
			json(402, {}),
			json(500, {})
		]) {
			const stripe = stripePayments('sk', scripted(res).fetchImpl);
			await expect(stripe.updateIntent('pi_1', order(), 2)).rejects.toBeInstanceOf(
				PaymentProviderError
			);
		}
	});

	it('refuses a response without a usable id or client secret, and defaults the rest', async () => {
		for (const bad of [
			{},
			{ id: 'not-pi', client_secret: 'x' },
			{ id: 'pi_1', client_secret: null }
		]) {
			const stripe = stripePayments('sk', scripted(json(200, bad)).fetchImpl);
			await expect(stripe.createIntent(order())).rejects.toThrow(/no payment/);
		}
		const stripe = stripePayments(
			'sk',
			scripted(json(200, { id: 'pi_9', client_secret: 's' })).fetchImpl
		);
		const intent = await stripe.createIntent(order());
		expect(intent).toMatchObject({ id: 'pi_9', status: 'unknown', currency: '' });
		expect(Number.isNaN(intent.amount)).toBe(true);
	});

	it('refuses ids that are not PaymentIntents before any request is made', async () => {
		const { fetchImpl, calls } = scripted();
		const stripe = stripePayments('sk', fetchImpl);
		await fc.assert(
			fc.asyncProperty(
				fc.string().filter((s) => !/^pi_[A-Za-z0-9_]+$/.test(s)),
				async (id) => {
					await expect(stripe.retrieveIntent(id)).rejects.toBeInstanceOf(PaymentProviderError);
					await expect(stripe.updateIntent(id, order(), 1)).rejects.toBeInstanceOf(
						PaymentProviderError
					);
				}
			)
		);
		expect(calls).toEqual([]);
	});

	it('sends one idempotency key per order revision', async () => {
		const s = scripted(json(200, goodIntent), json(200, goodIntent));
		const stripe = stripePayments('sk', s.fetchImpl);
		await stripe.updateIntent('pi_1', order(), 3);
		await stripe.retrieveIntent('pi_1');
		const headers = s.calls[0].init?.headers as Record<string, string>;
		expect(headers['Idempotency-Key']).toBe('order-intent-abcdef12-0000-r3');
	});
});

describe('stripePayments checkout sessions and closing', () => {
	it('adds shipping and exclusive tax as lines, but not tax already inside the prices', async () => {
		const exclusive = scripted(json(200, { id: 'cs_1', url: 'https://pay' }));
		await stripePayments('sk', exclusive.fetchImpl).createPayment(
			order({ shippingCents: 200, taxCents: 80, totalCents: 1280 }),
			{ successUrl: 'https://s', cancelUrl: 'https://c' }
		);
		const body = new URLSearchParams(exclusive.calls[0].init?.body as string);
		expect(body.get('line_items[1][price_data][product_data][name]')).toBe('Shipping');
		expect(body.get('line_items[2][price_data][product_data][name]')).toBe('Tax');

		const inclusive = scripted(json(200, { id: 'cs_2' }));
		const session = await stripePayments('sk', inclusive.fetchImpl).createPayment(
			order({ shippingCents: 0, taxCents: 80, totalCents: 1000 }),
			{ successUrl: 'https://s', cancelUrl: 'https://c' }
		);
		expect(session.redirectUrl).toBeNull();
		const b2 = new URLSearchParams(inclusive.calls[0].init?.body as string);
		expect(b2.get('line_items[1][price_data][product_data][name]')).toBeNull();
	});

	it('clamps the expiry between 30 minutes and 24 hours', async () => {
		const now = Math.floor(Date.now() / 1000);
		const expiryFor = async (expiresInMinutes: number) => {
			const s = scripted(json(200, { id: 'cs_1' }));
			await stripePayments('sk', s.fetchImpl).createPayment(order(), {
				successUrl: 'https://s',
				cancelUrl: 'https://c',
				expiresInMinutes
			});
			return Number(new URLSearchParams(s.calls[0].init?.body as string).get('expires_at')) - now;
		};
		await fc.assert(
			fc.asyncProperty(fc.double({ min: 0, max: 100000, noNaN: true }), async (m) => {
				const delta = await expiryFor(m);
				expect(delta).toBeGreaterThanOrEqual(30 * 60 - 2);
				expect(delta).toBeLessThanOrEqual(1440 * 60 + 2);
			}),
			{ numRuns: 25 }
		);
	});

	it('fails on a refused session and on one with no id', async () => {
		const urls = { successUrl: 'https://s', cancelUrl: 'https://c' };
		await expect(
			stripePayments('sk', scripted(json(500, {})).fetchImpl).createPayment(order(), urls)
		).rejects.toThrow(/refused/);
		await expect(
			stripePayments('sk', scripted(json(200, {})).fetchImpl).createPayment(order(), urls)
		).rejects.toThrow(/no session id/);
	});

	it('creates an on-page intent when given a returnUrl', async () => {
		const s = scripted(json(200, goodIntent));
		const out = await stripePayments('sk', s.fetchImpl).createPayment(order(), {
			returnUrl: 'https://r'
		} as never);
		expect(out).toMatchObject({ reference: 'pi_1', redirectUrl: null, clientSecret: 'cs' });
	});

	it('closes a payment only when Stripe says it is closed', async () => {
		const pi = (...r: Response[]) => stripePayments('sk', scripted(...r).fetchImpl);
		expect(await pi(json(200, {})).expirePayment('pi_1')).toBe(true);
		expect(await pi(json(200, {})).expirePayment('cs_1')).toBe(true);
		expect(await pi(json(400, {}), json(200, { status: 'canceled' })).expirePayment('pi_1')).toBe(
			true
		);
		expect(await pi(json(400, {}), json(200, { status: 'expired' })).expirePayment('cs_1')).toBe(
			true
		);
		expect(await pi(json(400, {}), json(200, { status: 'succeeded' })).expirePayment('pi_1')).toBe(
			false
		);
		expect(await pi(json(400, {}), json(200, { status: 'canceled' })).expirePayment('cs_1')).toBe(
			false
		);
		expect(await pi(json(400, {}), json(404, {})).expirePayment('pi_1')).toBe(false);
		expect(await pi().expirePayment('nonsense')).toBe(false);
	});
});

describe('verifyStripeSignature', () => {
	it('refuses a missing header, a missing secret, junk, and an old timestamp', async () => {
		expect(await verifyStripeSignature('{}', null, 's')).toBe(false);
		expect(await verifyStripeSignature('{}', 't=1,v1=aa', '')).toBe(false);
		expect(await verifyStripeSignature('{}', 'garbage', 's')).toBe(false);
		expect(await verifyStripeSignature('{}', 't=abc,v1=aa', 's')).toBe(false);
		expect(await verifyStripeSignature('{}', 't=1', 's')).toBe(false);
		expect(await verifyStripeSignature('{}', 't=1,v1=aa', 's', 10_000)).toBe(false);
		expect(await verifyStripeSignature('{}', 't=1,v1=aa', 's', 1)).toBe(false);
	});
});
