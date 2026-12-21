import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
	checkOrigin,
	crossSiteResponse,
	isOriginExempt,
	ORIGIN_EXEMPT_PREFIXES,
	originInputFor,
	type OriginCheckInput
} from '../../src/lib/server/origin-guard';
import { originGuardHandler } from '../../src/hooks.server';

const SITE = 'https://site.example';
const base: OriginCheckInput = {
	method: 'POST',
	pathname: '/api/cms/posts',
	allowedOrigins: [SITE],
	hasSessionCookie: true,
	hasAuthorizationHeader: false,
	origin: SITE,
	referer: null,
	secFetchSite: null
};

describe('checkOrigin', () => {
	it('allows the same origin and refuses every other, for any unsafe method', () => {
		const method = fc.constantFrom('POST', 'PUT', 'PATCH', 'DELETE', 'post');
		fc.assert(
			fc.property(method, fc.webUrl(), (m, other) => {
				fc.pre(new URL(other).origin !== SITE);
				expect(checkOrigin({ ...base, method: m })).toBe('allow');
				expect(checkOrigin({ ...base, method: m, origin: other })).toBe('deny');
				expect(checkOrigin({ ...base, method: m, origin: null, referer: other })).toBe('deny');
			})
		);
	});

	it('never touches safe methods', () => {
		fc.assert(
			fc.property(fc.constantFrom('GET', 'HEAD', 'OPTIONS'), fc.webUrl(), (m, o) => {
				expect(checkOrigin({ ...base, method: m, origin: o })).toBe('exempt');
			})
		);
	});

	it('exempts webhooks and cron by whole path segment only', () => {
		for (const p of ['/api/v1/webhooks/stripe', '/api/cron/run', '/api/cron']) {
			expect(isOriginExempt(p)).toBe(true);
			expect(checkOrigin({ ...base, pathname: p, origin: 'https://evil.example' })).toBe('exempt');
		}
		for (const p of ['/api/cronjobs', '/api/v1/webhooks-x', '/api/v1/webhook', '/admin/api/cron'])
			expect(isOriginExempt(p)).toBe(false);
		expect([...ORIGIN_EXEMPT_PREFIXES]).toEqual(['/api/v1/webhooks', '/api/cron']);
	});

	it('exempts requests that do not ride the cookie: bearer keys, and no session', () => {
		const evil = { origin: 'https://evil.example' };
		expect(checkOrigin({ ...base, ...evil, hasAuthorizationHeader: true })).toBe('exempt');
		expect(checkOrigin({ ...base, ...evil, hasSessionCookie: false })).toBe('exempt');
	});

	it('uses Origin, then Referer, then Sec-Fetch-Site, and refuses "null"', () => {
		expect(checkOrigin({ ...base, origin: 'null' })).toBe('deny');
		expect(checkOrigin({ ...base, origin: 'not a url' })).toBe('deny');
		expect(checkOrigin({ ...base, origin: null, referer: `${SITE}/admin/x` })).toBe('allow');
		expect(checkOrigin({ ...base, origin: null, referer: 'garbage' })).toBe('deny');
		for (const [site, v] of [
			['same-origin', 'allow'],
			['none', 'allow'],
			['same-site', 'deny'],
			['cross-site', 'deny']
		] as const)
			expect(checkOrigin({ ...base, origin: null, secFetchSite: site })).toBe(v);
		// Origin wins over a friendlier Referer
		expect(
			checkOrigin({
				...base,
				origin: 'https://evil.example',
				referer: `${SITE}/`,
				secFetchSite: 'same-origin'
			})
		).toBe('deny');
		// no browser signal at all: not a browser
		expect(checkOrigin({ ...base, origin: null })).toBe('allow');
	});
});

describe('originInputFor and the hook', () => {
	function event(init: {
		url?: string;
		method?: string;
		headers?: Record<string, string>;
		session?: string;
	}) {
		const url = new URL(init.url ?? `${SITE}/api/profile`);
		// happy-dom's Headers treats Origin as a forbidden header and drops it, as a browser's
		// fetch() would, so the server-side view of the request is faked with a plain map.
		const headers = new Map(
			Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
		);
		return {
			url,
			request: {
				method: init.method ?? 'POST',
				headers: {
					get: (n: string) => headers.get(n.toLowerCase()) ?? null,
					has: (n: string) => headers.has(n.toLowerCase())
				}
			} as unknown as Request,
			cookies: { get: (n: string) => (n === 'session' ? init.session : undefined) }
		};
	}

	it('builds the allowed origins from the request URL and the proxy-upgraded one', () => {
		const e = event({
			url: 'http://site.example/x',
			headers: { 'x-forwarded-proto': 'https' },
			session: 's'
		});
		const input = originInputFor(e);
		expect([...input.allowedOrigins].sort()).toEqual([
			'http://site.example',
			'https://site.example'
		]);
		expect(input).toMatchObject({
			hasSessionCookie: true,
			hasAuthorizationHeader: false,
			method: 'POST'
		});
	});

	async function run(init: Parameters<typeof event>[0]) {
		const resolve = vi.fn(async () => new Response('ok'));
		const res = await originGuardHandler({ event: event(init), resolve } as never);
		return { res, resolve };
	}

	it('refuses a cross-site cookie write before any route runs', async () => {
		const { res, resolve } = await run({
			session: 's',
			headers: { origin: 'https://evil.example' }
		});
		expect(res.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
		expect((await crossSiteResponse().json()).message).toMatch(/Cross-site/);
	});

	it('lets same-origin, cookie-less and bearer requests through', async () => {
		expect((await run({ session: 's', headers: { origin: SITE } })).res.status).toBe(200);
		expect((await run({ headers: { origin: 'https://evil.example' } })).res.status).toBe(200);
		expect(
			(
				await run({
					session: 's',
					headers: { origin: 'https://evil.example', authorization: 'Bearer k' }
				})
			).res.status
		).toBe(200);
		expect(
			(await run({ method: 'GET', session: 's', headers: { origin: 'https://evil.example' } })).res
				.status
		).toBe(200);
	});
});

describe('every cookie-authenticated write is behind the guard', () => {
	const root = join(process.cwd(), 'src/routes');
	const walk = (dir: string): string[] =>
		readdirSync(dir).flatMap((name) => {
			const p = join(dir, name);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	const files = walk(root);

	it('the hook sits in the sequence before authHandler', () => {
		const hooks = readFileSync(join(process.cwd(), 'src/hooks.server.ts'), 'utf8');
		const seq = hooks.slice(hooks.indexOf('export const handle = sequence('));
		expect(seq.indexOf('originGuardHandler')).toBeGreaterThan(-1);
		expect(seq.indexOf('originGuardHandler')).toBeLessThan(seq.indexOf('authHandler'));
	});

	it('exempt routes never authenticate by the session', () => {
		const toRoute = (f: string) => f.slice(root.length).replace(/\\/g, '/');
		const exempt = files.filter(
			(f) => f.endsWith('+server.ts') && isOriginExempt(toRoute(f).replace(/\/\+server\.ts$/, ''))
		);
		expect(exempt.length).toBeGreaterThan(0);
		for (const f of exempt) {
			const src = readFileSync(f, 'utf8');
			expect(src, f).not.toMatch(
				/locals\.user|requireUser|requireAdmin|requireOwner|requirePermission/
			);
		}
	});

	it('no route or form action opts out by itself', () => {
		for (const f of files.filter((p) => /\+(server|page\.server)\.ts$/.test(p))) {
			expect(readFileSync(f, 'utf8'), f).not.toMatch(
				/checkOrigin\s*:\s*false|csrf\s*:\s*\{[^}]*false/
			);
		}
	});
});
