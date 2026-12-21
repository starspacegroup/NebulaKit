/**
 * Undo/redo as a stack of snapshots, with batched checkpoints.
 *
 * Pure: it holds snapshots and gives them back; the caller decides what a
 * snapshot is and how to apply one. Take a `checkpoint(current)` just before a
 * change. `batch(fn)` makes several changes one step: only the first
 * checkpoint inside it counts.
 *
 *   const h = createHistory<State>({ limit: 100 });
 *   h.checkpoint(state);  state = change(state);
 *   state = h.undo(state) ?? state;
 */
export interface History<T> {
	/** Remember `current` as the state to return to. Clears redo. */
	checkpoint(current: T): void;
	/** Run `fn`; all checkpoints inside it collapse into the first one. */
	batch<R>(fn: () => R): R;
	/** The previous state, or `null` if there is none. `current` goes to redo. */
	undo(current: T): T | null;
	/** The state undone last, or `null`. `current` goes back to undo. */
	redo(current: T): T | null;
	readonly undoDepth: number;
	readonly redoDepth: number;
	clear(): void;
}

export interface HistoryOptions {
	/** Most steps kept; the oldest is dropped first. Default 100. */
	limit?: number;
}

export function createHistory<T>(options: HistoryOptions = {}): History<T> {
	const limit = Math.max(1, Math.floor(options.limit ?? 100));
	let undoStack: T[] = [];
	let redoStack: T[] = [];
	let batchDepth = 0;
	let batchTaken = false;

	function push(stack: T[], value: T) {
		stack.push(value);
		if (stack.length > limit) stack.shift();
	}

	return {
		checkpoint(current) {
			if (batchDepth > 0) {
				if (batchTaken) return;
				batchTaken = true;
			}
			push(undoStack, current);
			redoStack = [];
		},
		batch(fn) {
			if (batchDepth === 0) batchTaken = false;
			batchDepth += 1;
			try {
				return fn();
			} finally {
				batchDepth -= 1;
				if (batchDepth === 0) batchTaken = false;
			}
		},
		undo(current) {
			const previous = undoStack.pop();
			if (previous === undefined) return null;
			push(redoStack, current);
			return previous;
		},
		redo(current) {
			const next = redoStack.pop();
			if (next === undefined) return null;
			push(undoStack, current);
			return next;
		},
		get undoDepth() {
			return undoStack.length;
		},
		get redoDepth() {
			return redoStack.length;
		},
		clear() {
			undoStack = [];
			redoStack = [];
		}
	};
}
