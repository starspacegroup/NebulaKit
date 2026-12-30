/**
 * A script or stylesheet of this build would not load (Vite's `vite:preloadError`), most often
 * because a deploy removed it. Load the page again, once. docs/UPDATES.md.
 */

export const CHUNK_KEY = 'app-chunk-reload';
/** A second failure inside this time is not fixed by reloading: leave the page as it is. */
export const CHUNK_WAIT_MS = 5 * 60_000;

export interface ChunkDeps {
	held: () => boolean;
	online: () => boolean;
	/** `sessionStorage`; reading it may throw, and then nothing reloads. */
	storage: () => Pick<Storage, 'getItem' | 'setItem'>;
	reload: () => void;
	/** Unsaved work: offer the new version instead. */
	offer: () => void;
	now?: () => number;
}

export function handleChunkError(event: Event, deps: ChunkDeps): 'reloaded' | 'offered' | 'left' {
	if (!deps.online()) return 'left';
	if (deps.held()) {
		deps.offer();
		return 'offered';
	}
	const now = (deps.now ?? Date.now)();
	try {
		const storage = deps.storage();
		const last = Number(storage.getItem(CHUNK_KEY) ?? NaN);
		if (now - last < CHUNK_WAIT_MS) return 'left';
		// Written first: without a record there is no protection from a reload loop.
		storage.setItem(CHUNK_KEY, String(now));
	} catch {
		return 'left';
	}
	event.preventDefault();
	deps.reload();
	return 'reloaded';
}
