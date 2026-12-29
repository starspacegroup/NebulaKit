import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
	defineUrlState,
	historyMode,
	parseUrlState,
	serializeUrlState,
	useUrlState
} from './url-state';

const schema = defineUrlState({
	q: { type: 'string', maxLength: 10 },
	status: { type: 'enum', values: ['paid', 'pending'] },
	page: { type: 'int', default: 1, min: 1, max: 999 },
	open: { type: 'string', history: 'push' },
	all: { type: 'bool' },
	n: { type: 'int' }
});

describe('parseUrlState', () => {
	it('reads typed values and defaults the rest', () => {
		expect(parseUrlState(schema, '')).toEqual({
			q: '',
			status: '',
			page: 1,
			open: '',
			all: false,
			n: 0
		});
		expect(parseUrlState(schema, 'q=abc&status=paid&page=3&all=1&open=x')).toMatchObject({
			q: 'abc',
			status: 'paid',
			page: 3,
			all: true,
			open: 'x'
		});
		expect(parseUrlState(schema, new URLSearchParams('all=true')).all).toBe(true);
	});
	it('turns invalid values into defaults', () => {
		const v = parseUrlState(schema, 'status=evil&page=0&n=1.5&q=abcdefghijklmnop');
		expect(v.status).toBe('');
		expect(v.page).toBe(1);
		expect(v.n).toBe(0);
		expect(v.q).toBe('abcdefghij');
		expect(parseUrlState(schema, 'page=1000').page).toBe(1);
		expect(parseUrlState(schema, 'page=abc').page).toBe(1);
		expect(parseUrlState(schema, 'n=-4').n).toBe(-4);
	});
});

describe('serializeUrlState', () => {
	it('leaves defaults out, keeps unknown params, orders schema keys first', () => {
		expect(serializeUrlState(schema, { page: 1 })).toBe('');
		expect(serializeUrlState(schema, { status: 'paid', page: 2 }, 'utm=a&q=hi')).toBe(
			'q=hi&status=paid&page=2&utm=a'
		);
		expect(serializeUrlState(schema, { all: true })).toBe('all=1');
		expect(serializeUrlState(schema, { all: false }, 'all=1')).toBe('');
		expect(serializeUrlState(schema, { q: '' }, new URLSearchParams('q=x'))).toBe('');
	});
	it('never writes an invalid value', () => {
		expect(serializeUrlState(schema, { status: 'evil' as never, page: -3 })).toBe('');
	});
	it('property: parse(serialize(v)) gives v back for valid values', () => {
		fc.assert(
			fc.property(
				fc.record({
					q: fc.string({ maxLength: 10 }),
					status: fc.constantFrom('', 'paid', 'pending'),
					page: fc.integer({ min: 1, max: 999 }),
					open: fc.string(),
					all: fc.boolean(),
					n: fc.integer({ min: -1000, max: 1000 })
				}),
				(v) => {
					expect(parseUrlState(schema, serializeUrlState(schema, v))).toEqual(v);
				}
			)
		);
	});
	it('property: parse never throws and always yields valid values', () => {
		fc.assert(
			fc.property(fc.string(), (qs) => {
				const v = parseUrlState(schema, qs);
				expect(['', 'paid', 'pending']).toContain(v.status);
				expect(v.page).toBeGreaterThanOrEqual(1);
				expect(v.q.length).toBeLessThanOrEqual(10);
			})
		);
	});
});

describe('historyMode', () => {
	const before = parseUrlState(schema, '');
	it('typing replaces, anything else pushes, no change is nothing', () => {
		expect(historyMode(schema, before, { q: 'a' })).toBe('replace');
		expect(historyMode(schema, before, { status: 'paid' })).toBe('push');
		expect(historyMode(schema, before, { open: 'x' })).toBe('push');
		expect(historyMode(schema, before, { q: 'a', page: 2 })).toBe('push');
		expect(historyMode(schema, before, { q: '' })).toBe('none');
		expect(historyMode(schema, before, {})).toBe('none');
		expect(historyMode(schema, before, { nope: 1 } as never)).toBe('none');
	});
});

describe('useUrlState', () => {
	const mk = (href: string) => {
		const goto = vi.fn(async (..._args: unknown[]) => {});
		return {
			goto,
			state: useUrlState(schema, { getUrl: () => new URL(href, 'https://x.test'), goto })
		};
	};
	it('reads, builds links, and navigates with the right history mode', async () => {
		const { state, goto } = mk('/admin/orders?status=paid&utm=a#top');
		expect(state.get().status).toBe('paid');
		expect(state.href({ page: 2 })).toBe('/admin/orders?status=paid&page=2&utm=a#top');
		expect(state.href({ status: '' })).toBe('/admin/orders?utm=a#top');
		await state.set({ q: 'abc' });
		expect(goto).toHaveBeenLastCalledWith('/admin/orders?q=abc&status=paid&utm=a#top', {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
		await state.set({ page: 2 });
		expect((goto.mock.calls.at(-1)![1] as { replaceState: boolean }).replaceState).toBe(false);
		goto.mockClear();
		await state.set({ status: 'paid' });
		expect(goto).not.toHaveBeenCalled();
	});
});
