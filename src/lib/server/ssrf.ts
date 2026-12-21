/**
 * Server-side request forgery guard: fetch an address somebody else wrote without reaching this
 * machine, the Worker's network, or a cloud metadata endpoint.
 *
 * Use `safeFetch` for ANY `fetch` whose URL comes from a person, a stored setting, a webhook
 * config, or a page being previewed. Never call a bare `fetch(userUrl)`.
 *
 * - `isPrivateHost(hostname)` is pure. It is true for loopback, private, link-local, CGNAT,
 *   reserved and multicast IPv4 and IPv6, IPv4-mapped (`::ffff:a.b.c.d`), 6to4 and NAT64 forms that
 *   hide a private IPv4, the old inet_aton spellings (`2130706433`, `0x7f.1`, `0177.0.0.1`),
 *   `localhost`, `.local` / `.internal` / `.lan` style names, and any one-label name.
 * - `assertPublicUrl(raw)` allows only http(s), no embedded credentials, and no low port other than
 *   80 and 443, and refuses a private host.
 * - `safeFetch` follows redirects by hand and re-checks every hop, always with a timeout. With a
 *   `resolve` function (see `dohResolve`) it also looks the name up and refuses a public-looking
 *   name that points at a private address.
 *
 * Residual: a Worker has no pre-connect DNS hook, so a DNS server that answers differently to the
 * check and to the connection (rebinding) can still slip through the resolution check. Cloudflare's
 * runtime itself will not connect to private addresses; this guard is the application layer on top.
 */

export class SsrfError extends Error {
	override name = 'SsrfError';
}

const IPV4_PART = /^(?:0x[0-9a-f]+|0[0-7]*|[1-9]\d*)$/i;

/**
 * Parse every spelling `inet_aton` accepts: 1 to 4 parts, each decimal, `0x` hex or leading-zero
 * octal, the last part filling the remaining bytes. Returns the four bytes, or null when `host`
 * is not an IPv4 address in any of those spellings.
 */
export function parseIPv4(host: string): [number, number, number, number] | null {
	const parts = host.split('.');
	if (parts.length < 1 || parts.length > 4) return null;
	if (!parts.every((p) => IPV4_PART.test(p))) return null;
	const nums = parts.map((p) => {
		if (/^0x/i.test(p)) return parseInt(p.slice(2), 16);
		if (p.length > 1 && p.startsWith('0')) return parseInt(p, 8);
		return Number(p);
	});
	if (nums.some((n) => !Number.isSafeInteger(n))) return null;
	const last = nums.pop() as number;
	if (nums.some((n) => n > 255)) return null;
	const remaining = 4 - nums.length;
	if (last >= 256 ** remaining) return null;
	const bytes = [...nums];
	for (let i = remaining - 1; i >= 0; i--) bytes.push(Math.floor(last / 256 ** i) % 256);
	return bytes as [number, number, number, number];
}

function privateV4([a, b, c]: readonly number[]): boolean {
	return (
		a === 0 || // "this network"
		a === 10 ||
		a === 127 ||
		(a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
		(a === 169 && b === 254) || // link-local, cloud metadata
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168) ||
		(a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF protocol, TEST-NET-1
		(a === 198 && (b === 18 || b === 19)) || // benchmarking
		(a === 198 && b === 51 && c === 100) || // TEST-NET-2
		(a === 203 && b === 0 && c === 113) || // TEST-NET-3
		a >= 224 // multicast and reserved
	);
}

/** An IPv6 address (no brackets, no zone) as 8 groups, or null. */
function parseIPv6(h: string): number[] | null {
	if (!h.includes(':') || !/^[0-9a-f:.]+$/i.test(h)) return null;
	let s = h;
	const tail = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
	if (tail) {
		const p = parseIPv4(tail[1]);
		if (!p) return null;
		s = `${s.slice(0, -tail[1].length)}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
	}
	const halves = s.split('::');
	if (halves.length > 2) return null;
	const part = (x: string) =>
		x === '' ? [] : x.split(':').map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN));
	const a = part(halves[0]);
	const b = halves.length === 2 ? part(halves[1]) : [];
	if ([...a, ...b].some(Number.isNaN)) return null;
	if (halves.length === 1) return a.length === 8 ? a : null;
	if (a.length + b.length > 7) return null;
	return [...a, ...Array<number>(8 - a.length - b.length).fill(0), ...b];
}

const embedded = (hi: number, lo: number) => [hi >> 8, hi & 255, lo >> 8, lo & 255];

function privateV6(g: number[]): boolean {
	if (g.slice(0, 7).every((x) => x === 0) && g[7] <= 1) return true; // :: and ::1
	if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff)
		return privateV4(embedded(g[6], g[7])); // v4-mapped
	if (g.slice(0, 6).every((x) => x === 0)) return true; // the old v4-compatible form
	if (g[0] === 0x64 && g[1] === 0xff9b) {
		// NAT64: 64:ff9b::/96 embeds a v4 address; anything else under 64:ff9b::/32 (including
		// the local-use 64:ff9b:1::/48) is refused.
		return g.slice(2, 6).every((x) => x === 0) ? privateV4(embedded(g[6], g[7])) : true;
	}
	if (g[0] === 0x2002) return privateV4(embedded(g[1], g[2])); // 6to4 embeds a v4 address
	if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
	if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
	return (
		(g[0] & 0xfe00) === 0xfc00 || // unique local
		(g[0] & 0xffc0) === 0xfe80 || // link-local
		(g[0] & 0xffc0) === 0xfec0 || // old site-local
		(g[0] & 0xff00) === 0xff00 // multicast
	);
}

/** Pure. Is this literal address (v4 in any spelling, or v6) private or reserved? Names are false. */
export function isPrivateAddress(addr: string): boolean {
	const a = addr
		.trim()
		.replace(/^\[|\]$/g, '')
		.split('%')[0]
		.toLowerCase();
	const v4 = parseIPv4(a);
	if (v4) return privateV4(v4);
	const v6 = parseIPv6(a);
	if (v6) return privateV6(v6);
	return false;
}

const PRIVATE_SUFFIX =
	/\.(localhost|local|internal|lan|home|home\.arpa|intranet|corp|private|localdomain)$/;

/**
 * Pure. True for a host that is, or can only mean, this machine or a local network: a private or
 * reserved address in any spelling, `localhost`, a `.local`/`.internal`-style name, a name of one
 * label (a machine on the local network), or an empty host. Unparseable hosts are refused.
 */
export function isPrivateHost(hostname: string): boolean {
	const h = hostname
		.trim()
		.replace(/^\[|\]$/g, '')
		.replace(/\.$/, '')
		.toLowerCase();
	if (!h) return true;
	if (isPrivateAddress(h)) return true;
	if (parseIPv4(h) || parseIPv6(h.split('%')[0])) return false; // a public literal address
	if (h.includes(':')) return true; // looks like IPv6 but is not valid: refuse
	if (h === 'localhost' || !h.includes('.')) return true;
	return PRIVATE_SUFFIX.test(h);
}

/** Options for `assertPublicUrl`. */
export interface AssertOptions {
	/** Extra ports (below 1024) to allow. 80 and 443 are always allowed. */
	allowPorts?: readonly number[];
}

/**
 * Parse `raw` and return the URL when it is safe to fetch. Throws `SsrfError` for anything else:
 * a bad URL, a scheme other than http(s), embedded credentials, a low port, or a private host.
 */
export function assertPublicUrl(raw: string | URL, options: AssertOptions = {}): URL {
	let url: URL;
	try {
		url = new URL(String(raw));
	} catch {
		throw new SsrfError('Invalid URL');
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		throw new SsrfError(`Scheme ${url.protocol} is not allowed`);
	}
	if (url.username || url.password) throw new SsrfError('Credentials in a URL are not allowed');
	if (url.port) {
		const port = Number(url.port);
		const ok = port >= 1024 || port === 80 || port === 443 || options.allowPorts?.includes(port);
		if (!ok) throw new SsrfError(`Port ${url.port} is not allowed`);
	}
	if (isPrivateHost(url.hostname))
		throw new SsrfError('Private or local addresses are not allowed');
	return url;
}

/** Looks a name up and returns its A and AAAA addresses. */
export type Resolver = (hostname: string) => Promise<string[]>;

const DOH_URL = 'https://cloudflare-dns.com/dns-query';
const TYPE_A = 1;
const TYPE_AAAA = 28;

/**
 * A `Resolver` over DNS-over-HTTPS (a Worker has no `node:dns`). Throws when the lookup fails.
 * `fetchImpl` is for tests.
 */
export function dohResolve(fetchImpl: typeof fetch = fetch, timeoutMs = 3_000): Resolver {
	const ask = async (name: string, type: 'A' | 'AAAA', wanted: number): Promise<string[]> => {
		const res = await fetchImpl(`${DOH_URL}?name=${encodeURIComponent(name)}&type=${type}`, {
			headers: { Accept: 'application/dns-json' },
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!res.ok) throw new SsrfError(`DNS lookup failed (HTTP ${res.status})`);
		const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
		// A CNAME chain comes back as records of another type: keep only addresses.
		return (body.Answer ?? []).filter((a) => a.type === wanted).map((a) => a.data);
	};
	return async (hostname) => {
		const [v4, v6] = await Promise.all([
			ask(hostname, 'A', TYPE_A),
			ask(hostname, 'AAAA', TYPE_AAAA)
		]);
		return [...v4, ...v6];
	};
}

/**
 * `assertPublicUrl`, then, for a name (not a literal address), look it up and refuse it when any
 * answer is private. A lookup that fails is refused too: this guard fails closed.
 */
export async function assertPublicUrlResolved(
	raw: string | URL,
	resolve: Resolver,
	options: AssertOptions = {}
): Promise<URL> {
	const url = assertPublicUrl(raw, options);
	const host = url.hostname.replace(/^\[|\]$/g, '');
	if (parseIPv4(host) || host.includes(':')) return url;
	let answers: string[];
	try {
		answers = await resolve(host);
	} catch (e) {
		throw new SsrfError(`Could not check where ${host} points: ${(e as Error).message}`);
	}
	if (answers.some((a) => isPrivateAddress(a))) {
		throw new SsrfError('That name points at a private address');
	}
	return url;
}

export interface SafeFetchOptions extends AssertOptions {
	/** Whole-call limit across every redirect hop. Default 10 s. */
	timeoutMs?: number;
	/** Redirect hops to follow. Default 3. */
	maxRedirects?: number;
	/** Look names up and refuse private answers (see `dohResolve`). Off by default. */
	resolve?: Resolver;
	/** The fetch to use. Default: the global one. For tests. */
	fetchImpl?: typeof fetch;
}

/**
 * `fetch` for an address somebody else wrote. Redirects are followed by hand and every hop is
 * checked, so a public page cannot bounce the request to a private one. The `Authorization` and
 * `Cookie` headers are dropped when a hop changes origin. Always has a timeout.
 */
export async function safeFetch(
	raw: string | URL,
	init: RequestInit = {},
	options: SafeFetchOptions = {}
): Promise<Response> {
	const { timeoutMs = 10_000, maxRedirects = 3, resolve, fetchImpl = fetch } = options;
	const signal = init.signal ?? AbortSignal.timeout(timeoutMs);
	const check = (u: string | URL) =>
		resolve ? assertPublicUrlResolved(u, resolve, options) : assertPublicUrl(u, options);

	let url = await check(raw);
	let current: RequestInit = { ...init, signal, redirect: 'manual' };
	for (let hop = 0; hop <= maxRedirects; hop++) {
		const response = await fetchImpl(url, current);
		const location = response.headers.get('location');
		if (response.status < 300 || response.status >= 400 || !location) return response;
		await response.body?.cancel();
		const next = await check(new URL(location, url));
		if (next.origin !== url.origin) {
			const headers = new Headers(current.headers);
			headers.delete('authorization');
			headers.delete('cookie');
			current = { ...current, headers };
		}
		const method = (current.method ?? 'GET').toUpperCase();
		if (
			response.status === 303 ||
			((response.status === 301 || response.status === 302) && method === 'POST')
		) {
			current = { ...current, method: 'GET', body: undefined };
		}
		url = next;
	}
	throw new SsrfError('Too many redirects');
}
