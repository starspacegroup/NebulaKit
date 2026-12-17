import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOAST_ACTION_MIN, TOAST_DURATIONS, toast, toastDuration } from './toast';
import fc from 'fast-check';

describe('toast', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		toast.clear();
		vi.useRealTimers();
	});

	it('queues messages with a tone, in order', () => {
		toast.info('one');
		toast.success('two');
		toast.warning('three');
		toast.danger('four');
		expect(get(toast).map((t) => [t.message, t.tone])).toEqual([
			['one', 'info'],
			['two', 'success'],
			['three', 'warning'],
			['four', 'danger']
		]);
	});

	it('closes itself after its duration', () => {
		toast.push('brief', 'info', 1000);
		vi.advanceTimersByTime(999);
		expect(get(toast)).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(get(toast)).toHaveLength(0);
	});

	it('stays when the duration is 0, until dismissed', () => {
		const id = toast.push('sticky', 'info', 0);
		vi.advanceTimersByTime(60_000);
		expect(get(toast)).toHaveLength(1);
		toast.dismiss(id);
		expect(get(toast)).toHaveLength(0);
	});

	it('dismissing early cancels the timer, and clear empties everything', () => {
		const id = toast.push('a');
		toast.push('b');
		toast.dismiss(id);
		expect(get(toast).map((t) => t.message)).toEqual(['b']);
		toast.clear();
		vi.advanceTimersByTime(10_000);
		expect(get(toast)).toEqual([]);
	});
});

describe('toast severity and actions', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		toast.clear();
		vi.useRealTimers();
	});

	it('stays longer for worse news', () => {
		expect(TOAST_DURATIONS.success).toBeLessThan(TOAST_DURATIONS.info);
		expect(TOAST_DURATIONS.info).toBeLessThan(TOAST_DURATIONS.warning);
		expect(TOAST_DURATIONS.warning).toBeLessThan(TOAST_DURATIONS.danger);
		toast.success('ok');
		toast.danger('bad');
		vi.advanceTimersByTime(TOAST_DURATIONS.success);
		expect(get(toast).map((t) => t.message)).toEqual(['bad']);
		vi.advanceTimersByTime(TOAST_DURATIONS.danger);
		expect(get(toast)).toEqual([]);
	});

	it('an explicit duration, number or option, wins; 0 is sticky', () => {
		expect(toastDuration('danger', { duration: 100 })).toBe(100);
		expect(toastDuration('danger', { duration: 0 })).toBe(0);
		expect(toastDuration('danger', { duration: -5 })).toBe(0);
		toast.info('n', 50);
		toast.info('o', { duration: 80 });
		vi.advanceTimersByTime(60);
		expect(get(toast).map((t) => t.message)).toEqual(['o']);
	});

	it('a toast with an action gets at least the action floor', () => {
		const action = { label: 'Undo', onClick: vi.fn() };
		expect(toastDuration('success', { action })).toBe(TOAST_ACTION_MIN);
		expect(toastDuration('danger', { action })).toBe(TOAST_DURATIONS.danger);
		const id = toast.success('Deleted', { action });
		expect(get(toast).find((t) => t.id === id)?.action).toBe(action);
	});

	it('never returns a negative or shorter-than-floor time (property)', () => {
		fc.assert(
			fc.property(
				fc.constantFrom('info', 'success', 'warning', 'danger' as const),
				fc.option(fc.integer({ min: -1000, max: 100000 }), { nil: undefined }),
				fc.boolean(),
				(tone, duration, withAction) => {
					const ms = toastDuration(tone, {
						duration,
						action: withAction ? { label: 'x', onClick: () => {} } : undefined
					});
					expect(ms).toBeGreaterThanOrEqual(0);
					if (duration === undefined && withAction)
						expect(ms).toBeGreaterThanOrEqual(TOAST_ACTION_MIN);
				}
			)
		);
	});
});
