/**
 * A safe, versioned localStorage store.
 *
 * - Saves are debounced, and flushed when the page is hidden or closed.
 * - Every field is validated on load; a bad field falls back to its default
 *   and the good fields are kept.
 * - The stored envelope carries a version. Older versions go through the
 *   `migrations` chain; a newer or unreadable one yields the defaults.
 * - A corrupt store never throws. The app opens on its defaults.
 * - Storage that is missing, full, or blocked is ignored.
 */

export interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export type FieldValidators<T> = { [K in keyof T]?: (value: unknown) => boolean };

export interface PersistedOptions<T extends Record<string, unknown>> {
	key: string;
	/** Current schema version, a positive integer. */
	version: number;
	defaults: T;
	/** Per-field checks. A field with no validator is accepted as it is. */
	validators?: FieldValidators<T>;
	/** `migrations[n]` turns version `n` data into version `n + 1` data. */
	migrations?: Record<number, (data: Record<string, unknown>) => Record<string, unknown>>;
	/** Wait this long after the last `save` before writing. Default 300 ms. */
	debounceMs?: number;
	/** Defaults to `localStorage` when it exists. */
	storage?: StorageLike | null;
}

export interface PersistedStore<T> {
	load(): T;
	/** Schedule a write of `value`. */
	save(value: T): void;
	/** Write the pending value now. */
	flush(): void;
	/** Drop the pending write and remove the stored value. */
	clear(): void;
	/** Remove the pagehide listeners. */
	dispose(): void;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneDefault<V>(value: V): V {
	return structuredClone(value);
}

/** Turn whatever was stored into a valid `T`. Pure; exported for tests. */
export function restoreValue<T extends Record<string, unknown>>(
	raw: string | null,
	options: Pick<PersistedOptions<T>, 'version' | 'defaults' | 'validators' | 'migrations'>
): T {
	const { version, defaults, validators = {}, migrations = {} } = options;
	const fresh = () => cloneDefault(defaults);
	if (raw === null) return fresh();

	let envelope: unknown;
	try {
		envelope = JSON.parse(raw);
	} catch {
		return fresh();
	}
	if (!isPlainObject(envelope) || !Number.isInteger(envelope.v) || !isPlainObject(envelope.data)) {
		return fresh();
	}

	let storedVersion = envelope.v as number;
	let data: Record<string, unknown> = envelope.data;
	if (storedVersion < 1 || storedVersion > version) return fresh();
	while (storedVersion < version) {
		const step = migrations[storedVersion];
		if (!step) return fresh();
		try {
			const next = step(data);
			if (!isPlainObject(next)) return fresh();
			data = next;
		} catch {
			return fresh();
		}
		storedVersion += 1;
	}

	const result: Record<string, unknown> = {};
	for (const field of Object.keys(defaults)) {
		const check = (validators as Record<string, ((v: unknown) => boolean) | undefined>)[field];
		const value = data[field];
		let ok = field in data;
		if (ok && check) {
			try {
				ok = check(value);
			} catch {
				ok = false;
			}
		}
		result[field] = ok ? value : cloneDefault(defaults[field]);
	}
	return result as T;
}

export function createPersisted<T extends Record<string, unknown>>(
	options: PersistedOptions<T>
): PersistedStore<T> {
	const { key, version, debounceMs = 300 } = options;
	const storage: StorageLike | null =
		options.storage !== undefined
			? options.storage
			: typeof localStorage !== 'undefined'
				? localStorage
				: null;

	let pending: { value: T } | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;

	function write() {
		if (!pending) return;
		const { value } = pending;
		pending = null;
		if (!storage) return;
		try {
			storage.setItem(key, JSON.stringify({ v: version, data: value }));
		} catch {
			// Full, blocked, or not serializable: the app keeps working without saving.
		}
	}

	function cancelTimer() {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	}

	function flush() {
		cancelTimer();
		write();
	}

	const onHide = () => flush();
	const onVisibility = () => {
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flush();
	};
	if (typeof window !== 'undefined') {
		window.addEventListener('pagehide', onHide);
		window.addEventListener('visibilitychange', onVisibility);
	}

	return {
		load() {
			let raw: string | null = null;
			try {
				raw = storage ? storage.getItem(key) : null;
			} catch {
				raw = null;
			}
			return restoreValue(raw, options);
		},
		save(value) {
			pending = { value };
			cancelTimer();
			timer = setTimeout(flush, debounceMs);
		},
		flush,
		clear() {
			cancelTimer();
			pending = null;
			try {
				storage?.removeItem(key);
			} catch {
				// ignore
			}
		},
		dispose() {
			cancelTimer();
			if (typeof window !== 'undefined') {
				window.removeEventListener('pagehide', onHide);
				window.removeEventListener('visibilitychange', onVisibility);
			}
		}
	};
}
