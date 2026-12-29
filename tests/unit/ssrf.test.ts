import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
	SsrfError,
	assertPublicUrl,
	assertPublicUrlResolved,
	dohResolve,
	isPrivateAddress,
	isPrivateHost,
	parseIPv4,
	safeFetch
} from '../../src/lib/server/ssrf';

describe('parseIPv4', () => {
	it.each([
		['127.0.0.1', [127, 0, 0, 1]],
		['2130706433', [127, 0, 0, 1]],
		['0x7f.1', [127, 0, 0, 1]],
		['0177.0.0.1', [127, 0, 0, 1]],
		['0x7f000001', [127, 0, 0, 1]],
		['10.1', [10, 0, 0, 1]],
		['8.8.8.8', [8, 8, 8, 8]]
	])('%s', (host, bytes) => expect(parseIPv4(host)).toEqual(bytes));
	it.each([
		'',
		'a.b.c.d',
		'256.1.1.1',
		'1.2.3.4.5',
		'4294967296',
		'1..2',
		'0xzz',
		'09.1.1.1',
		'example.com'
	])('rejects %s', (h) => expect(parseIPv4(h)).toBeNull());
});

describe('isPrivateHost', () => {
	it.each([
		'localhost',
		'LOCALHOST.',
		'foo.localhost',
		'printer.local',
		'db.internal',
		'metadata.google.internal',
		'nas.lan',
		'router.home.arpa',
		'intranet',
		'a-machine',
		'',
		'127.0.0.1',
		'10.0.0.5',
		'172.16.0.1',
		'172.31.255.255',
		'192.168.1.1',
		'169.254.169.254',
		'100.64.0.1',
		'0.0.0.0',
		'224.0.0.1',
		'255.255.255.255',
		'198.18.0.1',
		'192.0.2.1',
		'2130706433',
		'0x7f.1',
		'0177.0.0.1',
		'017700000001',
		'::',
		'::1',
		'[::1]',
		'fe80::1',
		'fe80::1%eth0',
		'fc00::1',
		'fd12:3456::1',
		'ff02::1',
		'::ffff:127.0.0.1',
		'::ffff:7f00:1',
		'[::ffff:10.0.0.1]',
		'::127.0.0.1',
		'64:ff9b::7f00:1',
		'64:ff9b::a9fe:a9fe',
		'64:ff9b:1::1',
		'2002:7f00:1::',
		'2002:a00:1::1',
		'2001:db8::1',
		'2001::1',
		'not:valid:v6',
		'::ffff:999.1.1.1',
		'a::b::c',
		'1:2:3:4:5:6:7',
		'1:2:3:4:5:6:7::8',
		'1:2:3:4:5:6:7:8:9',
		'192.0.0.9',
		'198.51.100.7',
		'203.0.113.7',
		'12345::1'
	])('private: %s', (h) => expect(isPrivateHost(h)).toBe(true));
	it.each([
		'example.com',
		'www.example.co.uk',
		'a.b.c.example.org',
		'8.8.8.8',
		'1.1.1.1',
		'172.15.0.1',
		'172.32.0.1',
		'100.63.0.1',
		'[2606:4700:4700::1111]',
		'2606:4700::1111',
		'::ffff:8.8.8.8',
		'64:ff9b::808:808',
		'1:2:3:4:5:6:7:8',
		'2002:808:808::'
	])('public: %s', (h) => expect(isPrivateHost(h)).toBe(false));

	it('property: every 10/8, 127/8, 192.168/16, 169.254/16 address is private in all spellings', () => {
		const byte = fc.integer({ min: 0, max: 255 });
		fc.assert(
			fc.property(
				byte,
				byte,
				byte,
				fc.constantFrom('10', '127', '192.168', '169.254', '172.16'),
				(a, b, c, prefix) => {
					const bytes = [...prefix.split('.').map(Number)];
					const tail = [a, b, c];
					while (bytes.length < 4) bytes.push(tail.shift() as number);
					const dotted = bytes.join('.');
					const num = bytes.reduce((n, x) => n * 256 + x, 0);
					expect(isPrivateHost(dotted)).toBe(true);
					expect(isPrivateHost(String(num))).toBe(true);
					expect(isPrivateHost(`0x${num.toString(16)}`)).toBe(true);
					expect(isPrivateHost(`::ffff:${dotted}`)).toBe(true);
					expect(isPrivateHost(`[::ffff:${dotted}]`)).toBe(true);
					expect(isPrivateAddress(dotted)).toBe(true);
				}
			)
		);
	});
	it('property: a dotted public name with no private suffix is never private', () => {
		const label = fc.stringMatching(/^[a-z][a-z0-9]{1,8}$/);
		fc.assert(
			fc.property(label, label, fc.constantFrom('com', 'org', 'net', 'io'), (a, b, tld) => {
				expect(isPrivateHost(`${a}.${b}.${tld}`)).toBe(false);
			})
		);
	});
	it('property: never throws on arbitrary input', () => {
		fc.assert(fc.property(fc.string(), (s) => typeof isPrivateHost(s) === 'boolean'));
	});
});

describe('assertPublicUrl', () => {
	it('returns public http(s) urls', () => {
		expect(assertPublicUrl('https://example.com/a?b=1').href).toBe('https://example.com/a?b=1');
		expect(assertPublicUrl(new URL('http://example.com:8080/')).port).toBe('8080');
		expect(assertPublicUrl('https://example.com:443/').hostname).toBe('example.com');
	});
	it.each([
		'not a url',
		'file:///etc/passwd',
		'ftp://example.com/',
		'gopher://example.com/',
		'javascript:alert(1)',
		'https://user:pw@example.com/',
		'https://example.com:22/',
		'http://localhost/',
		'http://127.0.0.1/',
		'http://2130706433/',
		'http://0x7f.1/',
		'http://[::1]/',
		'http://169.254.169.254/latest/meta-data',
		'http://[::ffff:7f00:1]/',
		'http://intranet/'
	])('refuses %s', (u) => expect(() => assertPublicUrl(u)).toThrow(SsrfError));
	it('can allow an extra low port', () => {
		expect(() => assertPublicUrl('https://example.com:22/')).toThrow();
		expect(assertPublicUrl('https://example.com:22/', { allowPorts: [22] }).port).toBe('22');
	});
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('dohResolve / assertPublicUrlResolved', () => {
	it('collects A and AAAA answers and ignores CNAMEs', async () => {
		const f = vi.fn(async (url: string | URL | Request) =>
			String(url).includes('type=AAAA')
				? json({ Answer: [{ type: 28, data: '2606::1' }] })
				: json({
						Answer: [
							{ type: 5, data: 'x.example.' },
							{ type: 1, data: '1.2.3.4' }
						]
					})
		);
		expect(await dohResolve(f as never)('example.com')).toEqual(['1.2.3.4', '2606::1']);
		expect(await dohResolve((async () => json({})) as never)('example.com')).toEqual([]);
	});
	it('refuses a public name that points at a private address', async () => {
		await expect(
			assertPublicUrlResolved('https://evil.example.com/', async () => ['10.0.0.1'])
		).rejects.toThrow(/private address/);
		await expect(
			assertPublicUrlResolved('https://evil.example.com/', async () => ['8.8.8.8', '::1'])
		).rejects.toThrow(SsrfError);
	});
	it('allows a public answer, skips lookup for literal addresses, and fails closed on lookup errors', async () => {
		const ok = vi.fn(async () => ['8.8.8.8']);
		await assertPublicUrlResolved('https://example.com/', ok);
		expect(ok).toHaveBeenCalledOnce();
		await assertPublicUrlResolved('https://8.8.8.8/', ok);
		await assertPublicUrlResolved('https://[2606:4700::1111]/', ok);
		expect(ok).toHaveBeenCalledOnce();
		await expect(
			assertPublicUrlResolved('https://example.com/', async () => {
				throw new Error('down');
			})
		).rejects.toThrow(/Could not check/);
		const bad = (async () => json({}, 500)) as never;
		await expect(assertPublicUrlResolved('https://example.com/', dohResolve(bad))).rejects.toThrow(
			SsrfError
		);
	});
});

describe('safeFetch', () => {
	const redirect = (to: string, status = 302) =>
		new Response(null, { status, headers: { location: to } });

	it('returns a normal response and never lets fetch follow redirects itself', async () => {
		const f = vi.fn(async (_u: unknown, _i?: RequestInit) => new Response('hi'));
		const res = await safeFetch('https://example.com/', {}, { fetchImpl: f as never });
		expect(await res.text()).toBe('hi');
		const init = f.mock.calls[0][1] as RequestInit;
		expect(init.redirect).toBe('manual');
		expect(init.signal).toBeInstanceOf(AbortSignal);
	});
	it('refuses a private start url without fetching', async () => {
		const f = vi.fn();
		await expect(
			safeFetch('http://169.254.169.254/', {}, { fetchImpl: f as never })
		).rejects.toThrow(SsrfError);
		expect(f).not.toHaveBeenCalled();
	});
	it('re-validates every redirect hop', async () => {
		const f = vi.fn(async (u: URL) =>
			u.hostname === 'example.com'
				? redirect('http://127.0.0.1:8080/admin')
				: new Response('secret')
		);
		await expect(safeFetch('https://example.com/', {}, { fetchImpl: f as never })).rejects.toThrow(
			SsrfError
		);
		expect(f).toHaveBeenCalledTimes(1);
	});
	it('follows public redirects, resolves relative ones, and gives up after the limit', async () => {
		const f = vi.fn(async (u: URL) =>
			u.pathname === '/a'
				? redirect('/b')
				: u.pathname === '/b'
					? new Response('done')
					: redirect('/a')
		);
		expect(
			await (await safeFetch('https://example.com/a', {}, { fetchImpl: f as never })).text()
		).toBe('done');
		const loop = vi.fn(async () => redirect('/again'));
		await expect(
			safeFetch('https://example.com/', {}, { fetchImpl: loop as never, maxRedirects: 2 })
		).rejects.toThrow(/Too many redirects/);
		expect(loop).toHaveBeenCalledTimes(3);
	});
	it('returns a 3xx without location as is', async () => {
		const f = vi.fn(async () => new Response(null, { status: 304 }));
		expect((await safeFetch('https://example.com/', {}, { fetchImpl: f as never })).status).toBe(
			304
		);
	});
	it('drops credentials across origins and turns a redirected POST into a GET', async () => {
		const seen: RequestInit[] = [];
		const f = vi.fn(async (u: URL, init: RequestInit) => {
			seen.push(init);
			return u.hostname === 'example.com'
				? redirect('https://other.example.org/x', 303)
				: new Response('ok');
		});
		await safeFetch(
			'https://example.com/',
			{
				method: 'POST',
				body: 'x',
				headers: { authorization: 'Bearer t', cookie: 'a=b', 'x-keep': '1' }
			},
			{ fetchImpl: f as never }
		);
		const h = new Headers(seen[1].headers);
		expect(h.get('authorization')).toBeNull();
		expect(h.get('cookie')).toBeNull();
		expect(h.get('x-keep')).toBe('1');
		expect(seen[1].method).toBe('GET');
		expect(seen[1].body).toBeUndefined();
	});
	it('keeps credentials and method on a same-origin 307', async () => {
		const seen: RequestInit[] = [];
		const f = vi.fn(async (u: URL, init: RequestInit) => {
			seen.push(init);
			return u.pathname === '/a' ? redirect('/b', 307) : new Response('ok');
		});
		await safeFetch(
			'https://example.com/a',
			{ method: 'POST', body: 'x', headers: { authorization: 't' } },
			{ fetchImpl: f as never }
		);
		expect(seen[1].method).toBe('POST');
		expect(new Headers(seen[1].headers).get('authorization')).toBe('t');
	});
	it('uses the resolver on the start url and on each hop', async () => {
		const resolve = vi.fn(async (h: string) =>
			h === 'bad.example.org' ? ['192.168.0.9'] : ['8.8.8.8']
		);
		const f = vi.fn(async () => redirect('https://bad.example.org/'));
		await expect(
			safeFetch('https://example.com/', {}, { fetchImpl: f as never, resolve })
		).rejects.toThrow(/private address/);
		expect(resolve).toHaveBeenCalledTimes(2);
	});
	it('honours a caller signal', async () => {
		const ctl = new AbortController();
		const f = vi.fn(async () => new Response('x'));
		await safeFetch('https://example.com/', { signal: ctl.signal }, { fetchImpl: f as never });
		expect((f.mock.calls[0] as unknown[])[1]).toMatchObject({ signal: ctl.signal });
	});
});
