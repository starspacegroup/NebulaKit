import { describe, expect, it } from 'vitest';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import {
	auditFromReport,
	auditablePaths,
	listAudits,
	runLighthouseSweep,
	saveAudit
} from '../../src/lib/server/lighthouse';
import { GET, POST } from '../../src/routes/api/lighthouse/report/+server';
import { lighthouseArgs, parseArgs, reduceReport } from '../../scripts/lighthouse-report.mjs';

const report = {
	lighthouseVersion: '12.0.0',
	categories: {
		performance: { score: 0.72, auditRefs: [{ id: 'lcp' }] },
		accessibility: { score: 1, auditRefs: [] },
		'best-practices': { score: 0.95, auditRefs: [] },
		seo: { score: 0.9, auditRefs: [] }
	},
	audits: { lcp: { score: 0.4, title: 'LCP', description: 'slow', displayValue: '4 s' } }
};
const path = auditablePaths()[0];

describe('auditFromReport', () => {
	it('accepts a real report for a known page', () => {
		const result = auditFromReport({ path, strategy: 'mobile', report });
		expect(result).toMatchObject({
			audit: { path, strategy: 'mobile', performance: 72, seo: 90, error: null }
		});
		expect('audit' in result && result.audit.findings.map((f) => f.auditId)).toEqual(['lcp']);
	});
	it.each([
		['an unknown path', { path: '/nope', strategy: 'mobile', report }],
		['an unknown strategy', { path, strategy: 'tablet', report }],
		['no report', { path, strategy: 'mobile' }],
		['a report with no categories', { path, strategy: 'mobile', report: { categories: {} } }],
		['no body', null]
	])('refuses %s', (_name, body) => {
		expect(auditFromReport(body)).toHaveProperty('problem');
	});
});

describe('/api/lighthouse/report', () => {
	const call = (method: 'GET' | 'POST', auth: string | null, body?: unknown, env: object = {}) => {
		const headers = new Headers();
		if (auth) headers.set('authorization', auth);
		const event = {
			request: new Request('https://x.test/api/lighthouse/report', {
				method,
				headers,
				body: body === undefined ? undefined : JSON.stringify(body)
			}),
			platform: { env: { CRON_SECRET: 's3cret', ...env } }
		} as never;
		return method === 'GET' ? GET(event) : POST(event);
	};

	it('needs the cron secret and fails closed without one', async () => {
		expect(() => call('GET', null)).toThrow();
		try {
			call('GET', 'Bearer wrong');
		} catch (e) {
			expect((e as { status: number }).status).toBe(401);
		}
		try {
			call('GET', 'Bearer s3cret', undefined, { CRON_SECRET: '' });
		} catch (e) {
			expect((e as { status: number }).status).toBe(503);
		}
	});
	it('lists the paths, and stores a posted report', async () => {
		const listing = (await (await call('GET', 'Bearer s3cret')).json()) as { paths: string[] };
		expect(listing.paths).toEqual(auditablePaths());
		const db = createSqliteD1();
		const res = await call(
			'POST',
			'Bearer s3cret',
			{ path, strategy: 'mobile', report },
			{ DB: db }
		);
		expect(await res.json()).toEqual({ saved: path, performance: 72 });
		expect((await listAudits(db))[0]).toMatchObject({ path, performance: 72 });
	});
	it('refuses a bad report and a missing database', async () => {
		const db = createSqliteD1();
		await expect(call('POST', 'Bearer s3cret', { path: '/x' }, { DB: db })).rejects.toMatchObject({
			status: 422
		});
		await expect(call('POST', 'Bearer s3cret', 'not json', { DB: db })).rejects.toMatchObject({
			status: 422
		});
		await expect(
			call('POST', 'Bearer s3cret', { path, strategy: 'mobile', report }, { DB: undefined })
		).rejects.toMatchObject({ status: 503 });
	});
});

describe('a failed sweep keeps the last good scores', () => {
	it('does not overwrite a page that has a good audit, but records a first failure', async () => {
		const db = createSqliteD1();
		const good = auditFromReport({ path, strategy: 'mobile', report });
		if (!('audit' in good)) throw new Error('fixture');
		await saveAudit(db, good.audit);
		const failing = (async () => ({ ok: false, status: 429 })) as never;
		const result = await runLighthouseSweep(db, { fetcher: failing, origin: 'https://x.test' });
		expect(result.failed).toBe(auditablePaths().length);
		const stored = await listAudits(db);
		const kept = stored.find((a) => a.path === path)!;
		expect(kept.performance).toBe(72);
		expect(kept.error).toBeNull();
		// A page with no good audit does record the failure, so the admin can see why.
		const other = auditablePaths()[1];
		expect(stored.find((a) => a.path === other)?.error).toContain('429');
	});
});

describe('scripts/lighthouse-report.mjs (pure parts)', () => {
	it('reduces a report to scores and audit titles only', () => {
		const reduced = reduceReport({
			...report,
			extra: 'dropped',
			audits: { lcp: { ...report.audits.lcp, details: { huge: true } } }
		});
		expect(reduced).toEqual({
			lighthouseVersion: '12.0.0',
			categories: {
				performance: { score: 0.72, auditRefs: [{ id: 'lcp' }] },
				accessibility: { score: 1, auditRefs: [] },
				'best-practices': { score: 0.95, auditRefs: [] },
				seo: { score: 0.9, auditRefs: [] }
			},
			audits: { lcp: { score: 0.4, title: 'LCP', description: 'slow', displayValue: '4 s' } }
		});
		expect(reduceReport(undefined)).toEqual({
			lighthouseVersion: undefined,
			categories: {},
			audits: {}
		});
	});
	it('reads the origin and strategy, and refuses a missing origin', () => {
		expect(parseArgs(['https://a.test/', 'desktop'])).toEqual({
			origin: 'https://a.test',
			strategy: 'desktop'
		});
		expect(parseArgs([], { SITE_ORIGIN: 'https://b.test' })).toEqual({
			origin: 'https://b.test',
			strategy: 'mobile'
		});
		expect(() => parseArgs([])).toThrow(/origin/);
		expect(() => parseArgs(['not-a-url'])).toThrow(/origin/);
	});
	it('builds the lighthouse arguments, desktop preset only when asked', () => {
		expect(lighthouseArgs('https://a.test/x', 'mobile')).not.toContain('--preset=desktop');
		expect(lighthouseArgs('https://a.test/x', 'desktop')).toContain('--preset=desktop');
		expect(lighthouseArgs('https://a.test/x', 'mobile')).toContain('https://a.test/x');
	});
});
