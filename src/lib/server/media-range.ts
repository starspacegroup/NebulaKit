/**
 * HTTP byte ranges for /media. Safari and iOS will not play a <video> whose
 * server ignores `Range`, so the media route answers ranges with a 206.
 * Only a single range is honoured; a multi-range or malformed header is
 * treated as absent and the whole object is served, which RFC 9110 allows.
 */

export interface ByteRange {
	offset: number;
	length: number;
}

/** The cache header the media route sends on 200, 206 and 304 alike (RFC 9110 §15.4.5). */
export const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * Whether an `If-None-Match` header names `etag`. Comparison is weak (RFC 9110 §13.1.2):
 * `W/"x"` matches `"x"`, since proxies often weaken an ETag in transit. A list matches when any
 * member does, and `*` matches any current representation. A quoted tag may hold a comma.
 */
export function etagMatches(header: string | null, etag: string | null | undefined): boolean {
	if (!header || !etag) return false;
	if (header.trim() === '*') return true;
	const strip = (v: string) => v.trim().replace(/^W\//, '');
	const target = strip(etag);
	const members = header.match(/(?:W\/)?"[^"]*"/g) ?? [];
	return members.some((m) => strip(m) === target);
}

/**
 * Resolve a `Range` header against an object of `size` bytes.
 * Returns the range to serve, `null` to serve the whole object, or
 * `'unsatisfiable'` when the range starts past the end (a 416).
 */
export function parseByteRange(
	header: string | null,
	size: number
): ByteRange | null | 'unsatisfiable' {
	if (!header) return null;
	const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
	if (!match) return null;
	const [, startRaw, endRaw] = match;
	if (startRaw === '' && endRaw === '') return null;

	if (startRaw === '') {
		// bytes=-N: the last N bytes
		const suffix = Number(endRaw);
		if (suffix === 0) return 'unsatisfiable';
		const length = Math.min(suffix, size);
		return { offset: size - length, length };
	}

	const start = Number(startRaw);
	if (start >= size) return 'unsatisfiable';
	const end = endRaw === '' ? size - 1 : Math.min(Number(endRaw), size - 1);
	if (end < start) return null;
	return { offset: start, length: end - start + 1 };
}
