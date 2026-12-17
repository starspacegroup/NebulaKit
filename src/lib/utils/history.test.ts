import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createHistory } from './history';

describe('createHistory', () => {
	it('undoes and redoes in order', () => {
		const h = createHistory<number>();
		let s = 0;
		for (const n of [1, 2, 3]) {
			h.checkpoint(s);
			s = n;
		}
		s = h.undo(s)!;
		expect(s).toBe(2);
		s = h.undo(s)!;
		expect(s).toBe(1);
		expect(h.redoDepth).toBe(2);
		s = h.redo(s)!;
		expect(s).toBe(2);
		expect(h.undoDepth).toBe(2);
	});

	it('returns null at the ends', () => {
		const h = createHistory<number>();
		expect(h.undo(0)).toBeNull();
		expect(h.redo(0)).toBeNull();
	});

	it('a new checkpoint clears redo', () => {
		const h = createHistory<number>();
		h.checkpoint(0);
		h.undo(1);
		expect(h.redoDepth).toBe(1);
		h.checkpoint(5);
		expect(h.redoDepth).toBe(0);
	});

	it('batch makes one step, and nests', () => {
		const h = createHistory<number>();
		const r = h.batch(() => {
			h.checkpoint(0);
			h.batch(() => h.checkpoint(1));
			h.checkpoint(2);
			return 'done';
		});
		expect(r).toBe('done');
		expect(h.undoDepth).toBe(1);
		expect(h.undo(3)).toBe(0);
		h.batch(() => h.checkpoint(9));
		expect(h.undoDepth).toBe(1);
	});

	it('a batch that throws still ends the batch', () => {
		const h = createHistory<number>();
		expect(() =>
			h.batch(() => {
				h.checkpoint(0);
				throw new Error('x');
			})
		).toThrow('x');
		h.checkpoint(1);
		expect(h.undoDepth).toBe(2);
	});

	it('drops the oldest past the limit', () => {
		const h = createHistory<number>({ limit: 2 });
		h.checkpoint(1);
		h.checkpoint(2);
		h.checkpoint(3);
		expect(h.undoDepth).toBe(2);
		expect(h.undo(4)).toBe(3);
		expect(h.undo(3)).toBe(2);
		expect(h.undo(2)).toBeNull();
		expect(createHistory<number>({ limit: 0 }).undoDepth).toBe(0);
	});

	it('limits redo too', () => {
		const h = createHistory<number>({ limit: 1 });
		h.checkpoint(1);
		h.undo(2);
		h.checkpoint(5);
		h.checkpoint(6);
		h.undo(7);
		h.undo(6);
		expect(h.redoDepth).toBe(1);
	});

	it('clear empties both stacks', () => {
		const h = createHistory<number>();
		h.checkpoint(1);
		h.undo(2);
		h.clear();
		expect(h.undoDepth + h.redoDepth).toBe(0);
	});

	it('property: undo all then redo all restores the final state', () => {
		fc.assert(
			fc.property(fc.array(fc.integer(), { minLength: 1, maxLength: 50 }), (edits) => {
				const h = createHistory<number>({ limit: 1000 });
				let s = -1;
				for (const e of edits) {
					h.checkpoint(s);
					s = e;
				}
				const final = s;
				while (h.undoDepth > 0) s = h.undo(s)!;
				expect(s).toBe(-1);
				while (h.redoDepth > 0) s = h.redo(s)!;
				expect(s).toBe(final);
			})
		);
	});

	it('property: depth never exceeds the limit', () => {
		fc.assert(
			fc.property(fc.integer({ min: 1, max: 10 }), fc.array(fc.integer()), (limit, xs) => {
				const h = createHistory<number>({ limit });
				xs.forEach((x) => h.checkpoint(x));
				expect(h.undoDepth).toBeLessThanOrEqual(limit);
			})
		);
	});
});
