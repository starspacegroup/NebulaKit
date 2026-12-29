/**
 * Visibility-aware polling.
 *
 * - Pauses while the tab is hidden; on return it fetches at once if the data is older than one
 *   interval, then carries on.
 * - Backs off after a failure (interval x 2 per failure, up to `maxIntervalMs`) and returns to the
 *   normal rhythm after one success.
 * - Stale while error: the last good data stays in the state, flagged `stale`, until a fetch works.
 * - One request at a time; stopping aborts the one in flight.
 *
 *   const poll = usePolling(async (signal) => (await fetch('/api/x', { signal })).json(), {
 *     intervalMs: 5000,
 *     onChange: (s) => (state = s)
 *   });
 *   poll.start();  …  poll.stop();   // stop in onDestroy
 */

export interface PollState<T> {
	data: T | undefined;
	/** The last error while polling is failing; cleared by the next success. */
	error: unknown;
	/** True when `error` is set and `data` is from an earlier success. */
	stale: boolean;
	/** Failures in a row. */
	failures: number;
	/** `Date.now()` of the last success, or 0. */
	updatedAt: number;
	/** True while a request is in flight. */
	loading: boolean;
}

export interface PollOptions<T> {
	intervalMs: number;
	/** Longest wait after failures. Default 8 x `intervalMs`. */
	maxIntervalMs?: number;
	onChange?: (state: PollState<T>) => void;
	/** Fetch once when `start()` is called. Default true. */
	immediate?: boolean;
	// Injected for tests; the defaults are the browser's.
	now?: () => number;
	setTimer?: (fn: () => void, ms: number) => unknown;
	clearTimer?: (id: unknown) => void;
	isHidden?: () => boolean;
	onVisibilityChange?: (fn: () => void) => () => void;
}

export interface Polling<T> {
	start(): void;
	stop(): void;
	/** Fetch now, outside the schedule. */
	refresh(): Promise<void>;
	state(): PollState<T>;
}

/** The wait before the next request, after `failures` failures in a row. */
export function nextDelay(intervalMs: number, failures: number, maxIntervalMs: number): number {
	if (failures <= 0) return intervalMs;
	return Math.min(maxIntervalMs, intervalMs * 2 ** Math.min(failures, 30));
}

export function usePolling<T>(
	fetcher: (signal: AbortSignal) => Promise<T>,
	options: PollOptions<T>
): Polling<T> {
	const { intervalMs, onChange, immediate = true } = options;
	const maxIntervalMs = options.maxIntervalMs ?? intervalMs * 8;
	const now = options.now ?? Date.now;
	const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
	const clearTimer = options.clearTimer ?? ((id) => clearTimeout(id as number));
	const isHidden = options.isHidden ?? (() => typeof document !== 'undefined' && document.hidden);
	const onVisibility =
		options.onVisibilityChange ??
		((fn) => {
			if (typeof document === 'undefined') return () => {};
			document.addEventListener('visibilitychange', fn);
			return () => document.removeEventListener('visibilitychange', fn);
		});

	let state: PollState<T> = {
		data: undefined,
		error: undefined,
		stale: false,
		failures: 0,
		updatedAt: 0,
		loading: false
	};
	let running = false;
	let timer: unknown = null;
	let controller: AbortController | null = null;
	let unsubscribe: (() => void) | null = null;

	function set(patch: Partial<PollState<T>>) {
		state = { ...state, ...patch };
		onChange?.(state);
	}

	function clear() {
		if (timer !== null) {
			clearTimer(timer);
			timer = null;
		}
	}

	function schedule() {
		clear();
		if (!running || isHidden()) return;
		timer = setTimer(() => void tick(), nextDelay(intervalMs, state.failures, maxIntervalMs));
	}

	async function tick() {
		timer = null;
		if (!running || state.loading) return;
		if (isHidden()) return; // resumed by the visibility listener
		await fetchOnce();
		schedule();
	}

	async function fetchOnce() {
		if (state.loading) return;
		const mine = new AbortController();
		controller = mine;
		set({ loading: true });
		try {
			const data = await fetcher(mine.signal);
			if (mine.signal.aborted) return;
			set({ data, error: undefined, stale: false, failures: 0, updatedAt: now(), loading: false });
		} catch (error) {
			if (mine.signal.aborted) return;
			set({
				error,
				stale: state.data !== undefined,
				failures: state.failures + 1,
				loading: false
			});
		} finally {
			if (controller === mine) controller = null;
		}
	}

	function onVisible() {
		if (!running) return;
		if (isHidden()) {
			clear();
			return;
		}
		if (timer !== null || state.loading) return;
		const age = now() - state.updatedAt;
		if (state.updatedAt === 0 || age >= intervalMs || state.failures > 0) void tick();
		else schedule();
	}

	return {
		start() {
			if (running) return;
			running = true;
			unsubscribe = onVisibility(onVisible);
			if (immediate && !isHidden()) void tick();
			else schedule();
		},
		stop() {
			running = false;
			clear();
			unsubscribe?.();
			unsubscribe = null;
			const c = controller;
			controller = null;
			c?.abort();
			if (state.loading) set({ loading: false });
		},
		async refresh() {
			clear();
			await fetchOnce();
			schedule();
		},
		state: () => state
	};
}
