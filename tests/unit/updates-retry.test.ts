import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { fetchRetryingReads, READ_WAITS } from '$lib/updates/retry';

const wait = async () => {};
const respond = (status: number) => new Response(null, { status });

describe('fetchRetryingReads', () => {
	it('never sends a write twice, whatever happens', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom('POST', 'PUT', 'PATCH', 'DELETE', 'post'),
				fc.constantFrom(200, 500, 502, 503, 504, 0),
				async (method, status) => {
					const send = vi.fn(async () => {
						if (!status) throw new TypeError('network');
						return respond(status);
					});
					await fetchRetryingReads('/x', { method }, { fetch: send, wait }).catch(() => {});
					expect(send).toHaveBeenCalledTimes(1);
				}
			)
		);
	});

	it('asks a read again across a restart', async () => {
		const answers = [() => respond(503), () => Promise.reject(new TypeError()), () => respond(200)];
		const send = vi.fn(async () => answers.shift()!());
		const response = await fetchRetryingReads('/x', {}, { fetch: send, wait });
		expect(response.status).toBe(200);
		expect(send).toHaveBeenCalledTimes(3);
	});

	it('gives up after the last wait and returns what it got', async () => {
		const send = vi.fn(async () => respond(502));
		const response = await fetchRetryingReads('/x', { method: 'head' }, { fetch: send, wait });
		expect(response.status).toBe(502);
		expect(send).toHaveBeenCalledTimes(READ_WAITS.length + 1);
	});

	it('stops when the caller aborts', async () => {
		const signal = AbortSignal.abort();
		const send = vi.fn(async () => {
			throw new DOMException('aborted', 'AbortError');
		});
		await expect(fetchRetryingReads('/x', { signal }, { fetch: send, wait })).rejects.toThrow();
		expect(send).toHaveBeenCalledTimes(1);
	});

	it('uses the global fetch and a real timer by default', async () => {
		const send = vi.fn().mockResolvedValueOnce(respond(503)).mockResolvedValue(respond(200));
		vi.stubGlobal('fetch', send);
		const response = await fetchRetryingReads('/x', {}, { waits: [1] });
		expect(response.status).toBe(200);
	});
});
