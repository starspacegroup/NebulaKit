/**
 * Pure helpers for comparing revision snapshots. Kept out of `$lib/server` so
 * the history screens (which render in the browser) can use them too.
 */

/** Key order must not make two equal records look different. */
export function stable(value: unknown): string {
	return JSON.stringify(value, (_key, v) =>
		v && typeof v === 'object' && !Array.isArray(v)
			? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
			: v
	);
}

/** Fields that change on every save without the content changing. */
const VOLATILE = new Set(['updatedAt', 'updated_at']);

export function comparable(snapshot: Record<string, unknown>): string {
	return stable(Object.fromEntries(Object.entries(snapshot).filter(([k]) => !VOLATILE.has(k))));
}

/**
 * Names of the fields that differ between a revision and the one before it.
 * The history screens show these beside each version so a long list is
 * readable without opening every snapshot.
 */
export function changedFields(
	snapshot: Record<string, unknown>,
	previous: Record<string, unknown> | null
): string[] {
	if (!previous) return [];
	const keys = new Set([...Object.keys(snapshot), ...Object.keys(previous)]);
	return [...keys]
		.filter((key) => !VOLATILE.has(key) && stable(snapshot[key]) !== stable(previous[key]))
		.sort();
}
