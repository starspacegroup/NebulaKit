import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { nextDelay, usePolling, type PollState } from './polling';

/** A manual clock and timer so no real time passes. */
function harness(opts: { hidden?: boolean } = {}) {
	let t = 1000;
	let hidden = opts.hidden ?? false;
	const timers = new Map<number, { at: number; fn: () => void }>();
	let nextId = 1;
	let visFn: (() => void) | null = null;
	return {
		deps: {
			now: () => t,
			setTimer: (fn: () => void, ms: number) => {
				const id = nextId++;
				timers.set(id, { at: t + ms, fn });
				return id;
			},
			clearTimer: (id: unknown) => void timers.delete(id as number),
			isHidden: () => hidden,
			onVisibilityChange: (fn: () => void) => {
				visFn = fn;
				return () => {
					visFn = null;
				};
			}
		},
		pending: () => [...timers.values()].map((x) => x.at - t),
		/** Advance and run due timers (each may schedule more). */
		async advance(ms: number) {
			const end = t + ms;
			for (;;) {
				const due = [...timers.entries()]
					.filter(([, v]) => v.at <= end)
					.sort((a, b) => a[1].at - b[1].at)[0];
				if (!due) break;
				timers.delete(due[0]);
				t = Math.max(t, due[1].at);
				due[1].fn();
				await flush();
			}
			t = end;
		},
		setHidden(h: boolean) {
			hidden = h;
			visFn?.();
		},
		listening: () => visFn !== null
	};
}
const flush = async () => {
	for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('nextDelay', () => {
	it('doubles per failure up to the cap', () => {
		expect(nextDelay(1000, 0, 8000)).toBe(1000);
		expect(nextDelay(1000, 1, 8000)).toBe(2000);
		expect(nextDelay(1000, 3, 8000)).toBe(8000);
		expect(nextDelay(1000, 50, 8000)).toBe(8000);
	});
	it('property: never below the interval, never above the cap', () => {
		fc.assert(
			fc.property(fc.integer({ min: 1, max: 10_000 }), fc.nat(100), (i, f) => {
				const d = nextDelay(i, f, i * 8);
				expect(d).toBeGreaterThanOrEqual(i);
				expect(d).toBeLessThanOrEqual(i * 8);
			})
		);
	});
});

describe('usePolling', () => {
	it('fetches at once, then every interval', async () => {
		const h = harness();
		let n = 0;
		const states: PollState<number>[] = [];
		const p = usePolling(async () => ++n, {
			intervalMs: 1000,
			onChange: (s) => states.push(s),
			...h.deps
		});
		p.start();
		await flush();
		expect(p.state().data).toBe(1);
		await h.advance(1000);
		expect(p.state().data).toBe(2);
		await h.advance(3000);
		expect(p.state().data).toBe(5);
		p.stop();
		await h.advance(5000);
		expect(p.state().data).toBe(5);
		expect(h.listening()).toBe(false);
		expect(states.some((s) => s.loading)).toBe(true);
	});

	it('does nothing while hidden, and catches up when shown', async () => {
		const h = harness({ hidden: true });
		let n = 0;
		const p = usePolling(async () => ++n, { intervalMs: 1000, ...h.deps });
		p.start();
		await h.advance(10_000);
		expect(n).toBe(0);
		h.setHidden(false);
		await flush();
		expect(n).toBe(1);
		h.setHidden(true);
		expect(h.pending()).toEqual([]);
		await h.advance(5000);
		expect(n).toBe(1);
		h.setHidden(false); // data is older than one interval
		await flush();
		expect(n).toBe(2);
		p.stop();
	});

	it('does not refetch on show when the data is fresh', async () => {
		const h = harness();
		let n = 0;
		const p = usePolling(async () => ++n, { intervalMs: 1000, ...h.deps });
		p.start();
		await flush();
		h.setHidden(true);
		h.setHidden(false);
		await flush();
		expect(n).toBe(1);
		expect(h.pending()).toEqual([1000]);
		p.stop();
	});

	it('backs off on errors, keeps stale data, and recovers', async () => {
		const h = harness();
		let calls = 0;
		let fail = false;
		const p = usePolling(
			async () => {
				calls++;
				if (fail) throw new Error('down');
				return calls;
			},
			{ intervalMs: 1000, ...h.deps }
		);
		p.start();
		await flush();
		fail = true;
		await h.advance(1000);
		expect(p.state()).toMatchObject({ stale: true, failures: 1, data: 1 });
		expect(h.pending()).toEqual([2000]);
		await h.advance(2000);
		expect(p.state().failures).toBe(2);
		expect(h.pending()).toEqual([4000]);
		fail = false;
		await h.advance(4000);
		expect(p.state()).toMatchObject({ stale: false, failures: 0, error: undefined });
		expect(h.pending()).toEqual([1000]);
		p.stop();
	});

	it('an error before any data is not stale; a visible return retries at once after failure', async () => {
		const h = harness();
		let ok = false;
		let n = 0;
		const p = usePolling(
			async () => {
				n++;
				if (!ok) throw new Error('x');
				return n;
			},
			{ intervalMs: 1000, ...h.deps }
		);
		p.start();
		await flush();
		expect(p.state()).toMatchObject({ stale: false, failures: 1, data: undefined });
		ok = true;
		h.setHidden(true);
		h.setHidden(false);
		await flush();
		expect(p.state().data).toBe(2);
		p.stop();
	});

	it('stop aborts the request in flight and drops its result', async () => {
		const h = harness();
		let signal: AbortSignal | undefined;
		let release!: (v: number) => void;
		const p = usePolling(
			(s) => {
				signal = s;
				return new Promise<number>((r) => (release = r));
			},
			{ intervalMs: 1000, ...h.deps }
		);
		p.start();
		await flush();
		expect(p.state().loading).toBe(true);
		p.stop();
		expect(signal!.aborted).toBe(true);
		expect(p.state().loading).toBe(false);
		release(9);
		await flush();
		expect(p.state().data).toBeUndefined();
	});

	it('ignores a failure that arrives after stop', async () => {
		const h = harness();
		let rej!: (e: unknown) => void;
		const p = usePolling(() => new Promise<number>((_, r) => (rej = r)), {
			intervalMs: 1000,
			...h.deps
		});
		p.start();
		await flush();
		p.stop();
		rej(new Error('late'));
		await flush();
		expect(p.state().failures).toBe(0);
	});

	it('start twice is one loop; immediate:false waits an interval; refresh fetches now', async () => {
		const h = harness();
		let n = 0;
		const p = usePolling(async () => ++n, { intervalMs: 1000, immediate: false, ...h.deps });
		p.start();
		p.start();
		await flush();
		expect(n).toBe(0);
		await p.refresh();
		expect(n).toBe(1);
		await h.advance(1000);
		expect(n).toBe(2);
		p.stop();
	});

	it('works with the real clock and document', async () => {
		let n = 0;
		const p = usePolling(async () => ++n, { intervalMs: 5 });
		p.start();
		await new Promise((r) => setTimeout(r, 30));
		p.stop();
		expect(n).toBeGreaterThan(1);
		expect(p.state().updatedAt).toBeGreaterThan(0);
	});
});
