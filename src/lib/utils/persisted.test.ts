import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createPersisted, restoreValue, type StorageLike } from './persisted';

function memory(seed: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
	const data = new Map(Object.entries(seed));
	return {
		data,
		getItem: (k) => data.get(k) ?? null,
		setItem: (k, v) => void data.set(k, v),
		removeItem: (k) => void data.delete(k)
	};
}

const defaults = { name: 'anon', count: 0, tags: [] as string[] };
const validators = {
	name: (v: unknown) => typeof v === 'string',
	count: (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0,
	tags: (v: unknown) => Array.isArray(v) && v.every((t) => typeof t === 'string')
};
const base = { key: 'k', version: 1, defaults, validators };

describe('persisted store', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('round-trips a saved value', () => {
		const storage = memory();
		const s = createPersisted({ ...base, storage });
		s.save({ name: 'Ada', count: 3, tags: ['a'] });
		s.flush();
		expect(createPersisted({ ...base, storage }).load()).toEqual({
			name: 'Ada',
			count: 3,
			tags: ['a']
		});
	});

	it('debounces: one write for a burst, after the delay', () => {
		const storage = memory();
		const spy = vi.spyOn(storage, 'setItem');
		const s = createPersisted({ ...base, storage, debounceMs: 100 });
		s.save({ name: 'a', count: 1, tags: [] });
		s.save({ name: 'b', count: 2, tags: [] });
		vi.advanceTimersByTime(99);
		expect(spy).not.toHaveBeenCalled();
		vi.advanceTimersByTime(2);
		expect(spy).toHaveBeenCalledTimes(1);
		expect(createPersisted({ ...base, storage }).load().name).toBe('b');
	});

	it('flushes on pagehide and when the tab becomes hidden', () => {
		const storage = memory();
		const s = createPersisted({ ...base, storage });
		s.save({ name: 'x', count: 1, tags: [] });
		window.dispatchEvent(new Event('pagehide'));
		expect(storage.data.has('k')).toBe(true);

		storage.data.clear();
		s.save({ name: 'y', count: 1, tags: [] });
		Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
		window.dispatchEvent(new Event('visibilitychange'));
		expect(storage.data.has('k')).toBe(false);
		Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
		window.dispatchEvent(new Event('visibilitychange'));
		expect(storage.data.has('k')).toBe(true);
		s.dispose();
		storage.data.clear();
		s.save({ name: 'z', count: 1, tags: [] });
		window.dispatchEvent(new Event('pagehide'));
		expect(storage.data.has('k')).toBe(false);
	});

	it('keeps good fields and defaults the invalid ones', () => {
		const raw = JSON.stringify({ v: 1, data: { name: 'Ada', count: -5, tags: [1] } });
		expect(restoreValue(raw, base)).toEqual({ name: 'Ada', count: 0, tags: [] });
	});

	it('defaults a missing field and a throwing validator', () => {
		const raw = JSON.stringify({ v: 1, data: { count: 2 } });
		const out = restoreValue(raw, {
			...base,
			validators: {
				...validators,
				name: () => {
					throw new Error('boom');
				}
			}
		});
		expect(out).toEqual({ name: 'anon', count: 2, tags: [] });
	});

	it('does not share default objects between loads', () => {
		const a = restoreValue(null, base);
		a.tags.push('x');
		expect(restoreValue(null, base).tags).toEqual([]);
		expect(defaults.tags).toEqual([]);
	});

	it('falls back to defaults for corrupt stores', () => {
		for (const raw of [
			'{not json',
			'null',
			'[]',
			'"x"',
			JSON.stringify({ v: 1 }),
			JSON.stringify({ v: 1, data: [] }),
			JSON.stringify({ v: 'one', data: {} }),
			JSON.stringify({ v: 0, data: {} }),
			JSON.stringify({ v: 9, data: { name: 'future' } })
		]) {
			expect(restoreValue(raw, base)).toEqual(defaults);
		}
	});

	it('migrates old versions step by step', () => {
		const opts = {
			...base,
			version: 3,
			migrations: {
				1: (d: Record<string, unknown>) => ({ ...d, name: d.title }),
				2: (d: Record<string, unknown>) => ({ ...d, count: Number(d.count) })
			}
		};
		const raw = JSON.stringify({ v: 1, data: { title: 'Old', count: '4' } });
		expect(restoreValue(raw, opts)).toEqual({ name: 'Old', count: 4, tags: [] });
	});

	it('defaults when a migration is missing, throws, or returns junk', () => {
		const raw = JSON.stringify({ v: 1, data: { name: 'Old' } });
		expect(restoreValue(raw, { ...base, version: 2 })).toEqual(defaults);
		const throwing = {
			...base,
			version: 2,
			migrations: {
				1: () => {
					throw new Error('x');
				}
			}
		};
		expect(restoreValue(raw, throwing)).toEqual(defaults);
		const junk = { ...base, version: 2, migrations: { 1: () => [] as never } };
		expect(restoreValue(raw, junk)).toEqual(defaults);
	});

	it('survives storage that throws or is absent', () => {
		const broken: StorageLike = {
			getItem: () => {
				throw new Error('blocked');
			},
			setItem: () => {
				throw new Error('full');
			},
			removeItem: () => {
				throw new Error('blocked');
			}
		};
		const s = createPersisted({ ...base, storage: broken });
		expect(s.load()).toEqual(defaults);
		s.save({ name: 'a', count: 1, tags: [] });
		expect(() => s.flush()).not.toThrow();
		expect(() => s.clear()).not.toThrow();
		const none = createPersisted({ ...base, storage: null });
		none.save({ name: 'a', count: 1, tags: [] });
		none.flush();
		expect(none.load()).toEqual(defaults);
	});

	it('uses localStorage by default and clear removes the value and the pending write', () => {
		const s = createPersisted(base);
		s.save({ name: 'a', count: 1, tags: [] });
		s.flush();
		expect(localStorage.getItem('k')).not.toBeNull();
		s.save({ name: 'b', count: 1, tags: [] });
		s.clear();
		vi.advanceTimersByTime(1000);
		expect(localStorage.getItem('k')).toBeNull();
		s.dispose();
	});

	it('flush with nothing pending writes nothing', () => {
		const storage = memory();
		createPersisted({ ...base, storage }).flush();
		expect(storage.data.size).toBe(0);
	});

	describe('properties', () => {
		it('load never throws and always returns every field, whatever is stored', () => {
			fc.assert(
				fc.property(fc.string(), (raw) => {
					const out = restoreValue(raw, base);
					expect(Object.keys(out).sort()).toEqual(['count', 'name', 'tags']);
					expect(validators.count(out.count)).toBe(true);
					expect(validators.name(out.name)).toBe(true);
					expect(validators.tags(out.tags)).toBe(true);
				})
			);
		});

		it('arbitrary JSON in the envelope always yields a valid value', () => {
			fc.assert(
				fc.property(fc.jsonValue(), fc.integer({ min: -2, max: 3 }), (data, v) => {
					const out = restoreValue(JSON.stringify({ v, data }), base);
					expect(validators.count(out.count)).toBe(true);
					expect(validators.name(out.name)).toBe(true);
					expect(validators.tags(out.tags)).toBe(true);
				})
			);
		});

		it('a valid value survives save then load', () => {
			fc.assert(
				fc.property(
					fc.record({
						name: fc.string(),
						count: fc.integer({ min: 0, max: 1e6 }),
						tags: fc.array(fc.string())
					}),
					(value) => {
						const storage = memory();
						const s = createPersisted({ ...base, storage });
						s.save(value);
						s.flush();
						expect(createPersisted({ ...base, storage }).load()).toEqual(value);
						s.dispose();
					}
				)
			);
		});
	});
});
