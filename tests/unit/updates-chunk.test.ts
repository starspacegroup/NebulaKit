import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { CHUNK_WAIT_MS, handleChunkError, type ChunkDeps } from '$lib/updates/chunk';

function page(over: Partial<ChunkDeps> = {}) {
	const map = new Map<string, string>();
	const deps = {
		held: () => false,
		online: () => true,
		storage: () => ({
			getItem: (k: string) => map.get(k) ?? null,
			setItem: (k: string, v: string) => void map.set(k, v)
		}),
		reload: vi.fn(),
		offer: vi.fn(),
		...over
	};
	return deps;
}
const failure = () => new Event('vite:preloadError', { cancelable: true });

describe('a script of this build will not load', () => {
	it('never reloads twice inside the wait, whatever the order of failures', () => {
		fc.assert(
			fc.property(fc.array(fc.nat(CHUNK_WAIT_MS * 3), { maxLength: 30 }), (gaps) => {
				let now = 1_000_000_000;
				const reloads: number[] = [];
				const deps = page({ now: () => now, reload: () => reloads.push(now) });
				for (const gap of gaps) {
					now += gap;
					handleChunkError(failure(), deps);
				}
				return reloads.every((t, i) => i === 0 || t - reloads[i - 1] >= CHUNK_WAIT_MS);
			})
		);
	});

	it('offers instead of reloading over unsaved work', () => {
		const deps = page({ held: () => true });
		const event = failure();
		expect(handleChunkError(event, deps)).toBe('offered');
		expect(deps.offer).toHaveBeenCalled();
		expect(deps.reload).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);
	});

	it('leaves the page alone offline, or with no storage to stop a loop', () => {
		const offline = page({ online: () => false });
		const blocked = page({
			storage: () => {
				throw new Error('blocked');
			}
		});
		expect(handleChunkError(failure(), offline)).toBe('left');
		expect(handleChunkError(failure(), blocked)).toBe('left');
		expect(offline.reload).not.toHaveBeenCalled();
		expect(blocked.reload).not.toHaveBeenCalled();
	});
});
