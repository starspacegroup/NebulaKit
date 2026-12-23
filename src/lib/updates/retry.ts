/**
 * Reads retry, writes are never replayed (docs/UPDATES.md). A restart or a deploy can drop one
 * request. Asking again for a read is safe; sending a write again is not, because the first one may
 * have gone through.
 */

export const READ_WAITS = [700, 1600, 3500] as const;
const TRY_AGAIN = [502, 503, 504];

export interface RetryOptions {
	fetch?: typeof fetch;
	wait?: (ms: number) => Promise<unknown>;
	waits?: readonly number[];
}

export async function fetchRetryingReads(
	input: string | URL,
	init: RequestInit = {},
	options: RetryOptions = {}
): Promise<Response> {
	const send = options.fetch ?? fetch;
	const wait = options.wait ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
	const method = (init.method ?? 'GET').toUpperCase();
	const waits = method === 'GET' || method === 'HEAD' ? (options.waits ?? READ_WAITS) : [];

	for (const ms of waits) {
		try {
			const response = await send(input, init);
			if (!TRY_AGAIN.includes(response.status)) return response;
		} catch (error) {
			// The caller gave up: do not ask again.
			if (init.signal?.aborted) throw error;
		}
		await wait(ms);
	}
	return send(input, init);
}
