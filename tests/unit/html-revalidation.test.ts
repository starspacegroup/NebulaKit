import { htmlRevalidateHandler } from '../../src/hooks.server';
import { describe, expect, it } from 'vitest';

async function cacheControl(headers: Record<string, string>, user?: object) {
	const event = { locals: { user } } as never;
	const response = await htmlRevalidateHandler({
		event,
		resolve: async () => new Response('x', { headers })
	});
	return response.headers.get('cache-control');
}

describe('HTML is revalidated, so a deploy shows at once', () => {
	const html = { 'content-type': 'text/html; charset=utf-8' };

	it('asks the server before reusing a page', async () => {
		expect(await cacheControl(html)).toBe('public, max-age=0, must-revalidate');
		expect(await cacheControl(html, { id: '1' })).toBe('private, no-cache');
	});

	it('keeps what a route chose, and leaves other types alone', async () => {
		expect(await cacheControl({ ...html, 'cache-control': 'no-store' })).toBe('no-store');
		expect(await cacheControl({ 'content-type': 'application/json' })).toBeNull();
	});
});
