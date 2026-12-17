/**
 * Every handler under src/routes/api/admin checks the caller before it does anything.
 *
 * Two walkers over the real route files, so a new admin route cannot ship unguarded:
 *  1. Static: each exported HTTP handler's own source calls a guard from auth-guards.ts (or one of
 *     the named equivalents below).
 *  2. Behavioural: each handler, called with no signed-in user, answers 401 or 403 and reaches no
 *     binding (the platform it is given has none, so reaching one would throw something else).
 *
 * A route that is meant to be public goes in PUBLIC with the reason. Keep that list short.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(process.cwd(), 'src/routes/api/admin');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

/** Routes that are public on purpose. One reason each. */
const PUBLIC: Record<string, string> = {
	'ai-keys/status/+server.ts':
		'GET answers only { hasProviders: boolean } so the chat UI can hide itself; no key data'
};

/** What counts as checking the caller. */
const GUARDS = [
	/\brequireOwner\(/,
	/\brequireAdmin\(/,
	/\brequirePermission\(/,
	/\bcanRevealPii\(/,
	/\bassertCanManage\(/, // settings/analytics and stats-token: a local wrapper over canManageStatsConnection
	/\blocals\.user\??\.isOwner\b/
];

function walk(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? walk(path) : name === '+server.ts' ? [path] : [];
	});
}

/** The source of each exported HTTP handler, split at the next handler export. */
function handlers(source: string): Record<string, string> {
	const re = new RegExp(
		`export\\s+(?:const|async function|function)\\s+(${METHODS.join('|')})\\b`,
		'g'
	);
	const marks = [...source.matchAll(re)].map((m) => ({ method: m[1], at: m.index as number }));
	const out: Record<string, string> = {};
	marks.forEach((m, i) => {
		out[m.method] = source.slice(m.at, marks[i + 1]?.at ?? source.length);
	});
	return out;
}

const files = walk(ROOT).map((p) => ({ abs: p, rel: relative(ROOT, p) }));

describe('admin API guard walker', () => {
	it('finds the admin routes', () => {
		expect(files.length).toBeGreaterThan(10);
	});

	it('every allowlist entry is a real route and gives a reason', () => {
		for (const [rel, reason] of Object.entries(PUBLIC)) {
			expect(existsSync(join(ROOT, rel)), rel).toBe(true);
			expect(reason.length, rel).toBeGreaterThan(10);
		}
	});

	it('lists every handler that does not call a guard', () => {
		const unguarded: string[] = [];
		for (const { abs, rel } of files) {
			if (rel in PUBLIC) continue;
			const found = handlers(readFileSync(abs, 'utf8'));
			if (Object.keys(found).length === 0) unguarded.push(`${rel} (exports no handler)`);
			for (const [method, body] of Object.entries(found)) {
				if (!GUARDS.some((g) => g.test(body))) unguarded.push(`${rel} ${method}`);
			}
		}
		expect(unguarded).toEqual([]);
	});

	it('the walker itself spots an unguarded handler', () => {
		const bad = `export const GET = async () => json({ secret: 1 });
export const POST = async ({ locals }) => { requireAdmin(locals); };`;
		const found = handlers(bad);
		expect(Object.keys(found)).toEqual(['GET', 'POST']);
		expect(GUARDS.some((g) => g.test(found.GET))).toBe(false);
		expect(GUARDS.some((g) => g.test(found.POST))).toBe(true);
	});
});

describe('admin API handlers refuse an anonymous caller', () => {
	for (const { abs, rel } of files) {
		if (rel in PUBLIC) continue;
		const methods = Object.keys(handlers(readFileSync(abs, 'utf8')));
		for (const method of methods) {
			it(`${rel} ${method}`, async () => {
				const mod = (await import(/* @vite-ignore */ abs)) as Record<
					string,
					(e: unknown) => Promise<Response>
				>;
				const url = new URL('http://localhost/api/admin/x');
				const event = {
					locals: {},
					platform: { env: {} },
					params: { id: 'x' },
					url,
					cookies: { get: () => undefined, set: () => {}, delete: () => {} },
					request: new Request(url, {
						method,
						headers: { 'content-type': 'application/json' },
						body: method === 'GET' ? undefined : '{}'
					})
				};
				const status = await mod[method](event).then(
					(res) => res.status,
					(e: { status?: number }) => e.status
				);
				expect([401, 403], `${rel} ${method} answered ${status}`).toContain(status);
			});
		}
	}
});
