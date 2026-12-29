import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
	eventFacts,
	eventKind,
	findOrderIdByPaymentIntent,
	verifiedStripeEmail,
	STRIPE_WEBHOOK_EVENTS
} from '@nebulakit/commerce';
import { createSqliteD1 } from '../helpers/sqlite-d1';

describe('eventKind', () => {
	it('classifies every listed event, and anything else as other', () => {
		expect(eventKind('payment_intent.payment_failed')).toBe('failed');
		expect(eventKind('charge.refunded')).toBe('refunded');
		for (const t of STRIPE_WEBHOOK_EVENTS) expect(eventKind(t)).not.toBe('other');
		fc.assert(
			fc.property(
				fc.string().filter((s) => !(STRIPE_WEBHOOK_EVENTS as readonly string[]).includes(s)),
				(t) => {
					if (t === 'payment_intent.payment_failed' || t === 'charge.refunded') return;
					expect(eventKind(t)).toBe('other');
				}
			)
		);
	});
});

describe('eventFacts', () => {
	it('only counts a payment intent as money in when the type AND the status say so', () => {
		fc.assert(
			fc.property(
				fc.constantFrom('payment_intent.succeeded', 'payment_intent.processing'),
				fc.constantFrom('succeeded', 'processing', 'requires_action'),
				(type, status) => {
					const f = eventFacts(type, { id: 'pi_1', status, amount_received: 500 });
					expect(f.moneyIn).toBe(type === 'payment_intent.succeeded' && status === 'succeeded');
				}
			)
		);
	});

	it('reads the revision only when it is up to nine digits', () => {
		const rev = (revision: unknown) =>
			eventFacts('payment_intent.succeeded', { id: 'pi_1', metadata: { revision } }).revision;
		expect(rev('3')).toBe(3);
		expect(rev('007')).toBe(7);
		for (const bad of ['', '-1', '1.5', '1234567890', 'x', 4, undefined])
			expect(rev(bad)).toBeNull();
	});

	it('takes only whole non-negative safe integers as an amount', () => {
		const amount = (v: unknown) =>
			eventFacts('charge.refunded', { amount_refunded: v }).amountMinor;
		expect(amount(0)).toBe(0);
		fc.assert(
			fc.property(fc.anything(), (v) => {
				const ok = typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
				expect(amount(v)).toBe(ok ? v : null);
			})
		);
	});

	it('copes with a missing object, odd metadata and a hosted session', () => {
		expect(eventFacts('payment_intent.succeeded', undefined)).toMatchObject({
			objectId: null,
			orderId: null,
			moneyIn: false
		});
		expect(eventFacts('checkout.session.completed', { metadata: 'oops' }).orderId).toBeNull();
		expect(
			eventFacts('checkout.session.completed', {
				id: 'cs_1',
				payment_status: 'paid',
				amount_total: 900,
				currency: 'usd',
				payment_intent: 'pi_2',
				metadata: { orderId: 'o1' }
			})
		).toEqual({
			objectId: 'cs_1',
			orderId: 'o1',
			paymentIntent: 'pi_2',
			moneyIn: true,
			amountMinor: 900,
			currency: 'usd',
			revision: null
		});
	});
});

describe('verifiedStripeEmail', () => {
	it('is the card address when it is a non-empty string, otherwise null', () => {
		const ev = (email: unknown) => ({
			type: 'x',
			data: { object: { customer_details: { email } } }
		});
		expect(verifiedStripeEmail(ev('a@x.test') as never)).toBe('a@x.test');
		for (const bad of ['', 5, null, undefined])
			expect(verifiedStripeEmail(ev(bad) as never)).toBeNull();
		expect(verifiedStripeEmail({ type: 'x' } as never)).toBeNull();
	});
});

describe('findOrderIdByPaymentIntent', () => {
	it('is null for an intent nothing has seen', async () => {
		expect(await findOrderIdByPaymentIntent(createSqliteD1(), 'pi_none')).toBeNull();
	});
});
