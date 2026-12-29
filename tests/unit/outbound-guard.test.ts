import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { scanText } from '../../scripts/check-queries.mjs';
import {
	DEFAULT_OUTBOUND_TIMEOUT_MS,
	OutboundTimeoutError,
	fetchWithTimeout
} from '../../src/lib/server/outbound';

/**
 * Every outbound call goes through fetchWithTimeout. A bare fetch( to a slow upstream hangs until
 * Cloudflare gives up on the whole request (src/lib/server/outbound.ts). This is the guard: it fails
 * when a bare fetch( appears in server code, so the next OAuth callback or API client cannot skip it.
 */
const ROOTS = ['src/lib/server', 'src/lib/services', 'src/lib/timestamp', 'src/routes/api'];

function files(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) files(p, out);
		else if (/\.ts$/.test(name) && !/\.(test|spec)\./.test(name)) out.push(p);
	}
	return out;
}

describe('no bare fetch( in server code', () => {
	it('scanText flags a bare absolute fetch, and leaves the allowed shapes alone', () => {
		const text = [
			"const r = await fetch('https://api.example/x');",
			"const s = await fetchWithTimeout('https://api.example/x');",
			"const t = await event.fetch('/api/y');",
			"const u = await fetch('/api/early-access');",
			'const v = fetchImpl(url);',
			"// cost-guard: ok a fixed local call\nawait fetch('https://x.test');"
		].join('\n');
		expect(
			scanText('src/lib/server/a.ts', text)
				.filter((f) => f.rule === 'bare-fetch')
				.map((f) => f.line)
		).toEqual([1]);
		expect(
			scanText('src/lib/components/a.ts', text).filter((f) => f.rule === 'bare-fetch')
		).toEqual([]);
	});

	it.each(ROOTS)('%s has none', (root) => {
		const found = files(root).flatMap((file) =>
			scanText(file, readFileSync(file, 'utf8')).filter((f) => f.rule === 'bare-fetch')
		);
		expect(found.map((f) => `${f.file}:${f.line}`)).toEqual([]);
	});
});

describe('fetchWithTimeout', () => {
	it('passes the response through and always sets a signal', async () => {
		const impl = vi.fn(async (_u: unknown, init?: RequestInit) => {
			expect(init?.signal).toBeInstanceOf(AbortSignal);
			return new Response('ok');
		});
		const res = await fetchWithTimeout(
			'https://a.test/x',
			{ method: 'POST' },
			{ fetchImpl: impl as never }
		);
		expect(await res.text()).toBe('ok');
		expect(DEFAULT_OUTBOUND_TIMEOUT_MS).toBeGreaterThan(0);
	});

	it.each([false, true])(
		'times out into one error shape naming the host (untilHeaders %s)',
		async (untilHeaders) => {
			const impl = (_u: unknown, init?: RequestInit) =>
				new Promise<Response>((_res, rej) =>
					init!.signal!.addEventListener('abort', () => rej(init!.signal!.reason))
				);
			const err = await fetchWithTimeout(
				'https://slow.test/path?token=secret',
				{},
				{ timeoutMs: 10, untilHeaders, fetchImpl: impl as never }
			).catch((e) => e);
			expect(err).toBeInstanceOf(OutboundTimeoutError);
			expect(err.message).toContain('slow.test');
			expect(err.message).not.toContain('secret');
		}
	);

	it('lets a caller abort win and rethrows other errors as they are', async () => {
		const own = new AbortController();
		const impl = (_u: unknown, init?: RequestInit) =>
			new Promise<Response>((_res, rej) =>
				init!.signal!.addEventListener('abort', () => rej(init!.signal!.reason))
			);
		const pending = fetchWithTimeout(
			'https://a.test',
			{ signal: own.signal },
			{ timeoutMs: 5000, fetchImpl: impl as never }
		);
		own.abort(new Error('caller'));
		await expect(pending).rejects.toThrow('caller');
		await expect(
			fetchWithTimeout(
				'not a url',
				{},
				{
					fetchImpl: (async () => {
						throw new TypeError('net');
					}) as never
				}
			)
		).rejects.toThrow('net');
		const bad = await fetchWithTimeout(
			new Request('https://h.test/'),
			{},
			{ timeoutMs: 5, fetchImpl: impl as never }
		).catch((e) => e);
		expect(bad.host).toBe('h.test');
		const url = await fetchWithTimeout(
			new URL('https://u.test/'),
			{},
			{ timeoutMs: 5, fetchImpl: impl as never }
		).catch((e) => e);
		expect(url.host).toBe('u.test');
		const odd = await fetchWithTimeout(
			'nope',
			{},
			{ timeoutMs: 5, fetchImpl: impl as never }
		).catch((e) => e);
		expect(odd.host).toBe('upstream');
	});
});
