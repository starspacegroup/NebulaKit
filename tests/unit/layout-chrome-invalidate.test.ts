import { describe, expect, it, vi } from 'vitest';
import { createReadCache, type CacheEnv } from '../../src/lib/server/read-cache';
import { LAYOUT_CHROME_KEY, invalidateLayoutChrome } from '../../src/lib/server/layout-chrome';

function fakeEdge() {
	const store = new Map<string, string>();
	const edge = {
		match: async (req: Request) => {
			const hit = store.get(req.url);
			return hit === undefined ? undefined : new Response(hit);
		},
		put: async (req: Request, res: Response) => void store.set(req.url, await res.text()),
		delete: async (req: Request) => store.delete(req.url)
	} as unknown as Cache;
	return { edge, store };
}
const env = (edge: Cache | null): CacheEnv => ({ now: () => 0, edge: () => edge });

describe('read cache invalidate', () => {
	it('drops the copy in memory and at the edge so the next read is live', async () => {
		const { edge, store } = fakeEdge();
		const c = createReadCache(env(edge));
		const fn = vi.fn().mockResolvedValueOnce('one').mockResolvedValueOnce('two');
		expect(await c.cached('k', fn)).toBe('one');
		expect(await c.cached('k', fn)).toBe('one');
		await c.invalidate('k');
		expect(store.size).toBe(0);
		expect(await c.cached('k', fn)).toBe('two');
		expect(fn).toHaveBeenCalledTimes(2);
	});
	it('is a no-op without a Cache API, and never throws when the edge does', async () => {
		const none = createReadCache(env(null));
		await expect(none.invalidate('k')).resolves.toBeUndefined();
		const broken = { delete: async () => Promise.reject(new Error('x')) } as unknown as Cache;
		await expect(createReadCache(env(broken)).invalidate('k')).resolves.toBeUndefined();
	});
	it('the layout chrome helper targets the chrome key and is safe in tests', async () => {
		expect(LAYOUT_CHROME_KEY).toMatch(/^layout:chrome:/);
		await expect(invalidateLayoutChrome()).resolves.toBeUndefined();
	});
});
