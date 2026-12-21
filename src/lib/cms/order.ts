/**
 * Manual ordering of CMS items (migration 0062), pure so the rules are testable.
 *
 * The editor sends the new order of the items it showed. The `sort_order` values those items
 * already held are handed back out in that order, so the items it did not show (another page, a
 * filter) keep their places. Slots are made strictly increasing, so a legacy run of equal values
 * (every row 0) cannot leave two items tied.
 */

/** Slot for each position of `order`: the held slots, ascending, forced strictly increasing. */
export function assignSlots(order: readonly string[], heldSlots: readonly number[]): number[] {
	const sorted = [...heldSlots].sort((a, b) => a - b).slice(0, order.length);
	while (sorted.length < order.length) sorted.push((sorted[sorted.length - 1] ?? -1) + 1);
	for (let i = 1; i < sorted.length; i++) sorted[i] = Math.max(sorted[i], sorted[i - 1] + 1);
	return sorted;
}

/** Move one id to `toIndex` (counted with it removed), like `reorder()` but for a bare id list. */
export function moveId(ids: readonly string[], id: string, toIndex: number): string[] {
	const from = ids.indexOf(id);
	if (from < 0 || !Number.isFinite(toIndex)) return [...ids];
	const rest = ids.filter((x) => x !== id);
	rest.splice(Math.max(0, Math.min(Math.floor(toIndex), rest.length)), 0, id);
	return rest;
}
