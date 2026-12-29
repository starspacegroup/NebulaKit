import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	CONNECT_PATH,
	buildDashboardConnectUrl,
	dashboardOrigin
} from '../../src/lib/utils/dashboard-connect';
import { DASHBOARD_URL } from '../../src/lib/site.config';

const base = {
	dashboardUrl: 'https://dashboard.starspace.group',
	siteOrigin: 'https://example.com',
	token: 'nks_abc123',
	siteName: 'My Site'
};

describe('DASHBOARD_URL', () => {
	it('defaults to the StarSpace dashboard, https only', () => {
		expect(DASHBOARD_URL).toBe('https://dashboard.starspace.group');
		expect(new URL(DASHBOARD_URL).protocol).toBe('https:');
	});
});

describe('buildDashboardConnectUrl', () => {
	it('puts site, token and name in the fragment', () => {
		expect(buildDashboardConnectUrl(base)).toBe(
			'https://dashboard.starspace.group/connect/nebulakit#site=https%3A%2F%2Fexample.com&token=nks_abc123&name=My%20Site'
		);
	});

	it('never has a query string and targets only the configured origin', () => {
		const url = new URL(buildDashboardConnectUrl({ ...base, dashboardUrl: DASHBOARD_URL }));
		expect(url.search).toBe('');
		expect(url.origin).toBe(new URL(DASHBOARD_URL).origin);
		expect(url.pathname).toBe(CONNECT_PATH);
	});

	it('ignores any path or query on the configured dashboard URL', () => {
		const url = buildDashboardConnectUrl({ ...base, dashboardUrl: 'https://d.example/x?y=1#z' });
		expect(url.startsWith('https://d.example/connect/nebulakit#site=')).toBe(true);
		expect(url).not.toContain('?');
	});

	it('refuses a non-https or invalid dashboard URL', () => {
		expect(() => buildDashboardConnectUrl({ ...base, dashboardUrl: 'http://d.example' })).toThrow();
		expect(() =>
			buildDashboardConnectUrl({ ...base, dashboardUrl: 'javascript:alert(1)' })
		).toThrow();
		expect(() => dashboardOrigin('not a url')).toThrow();
	});

	it('round-trips random names and origins, with no raw # or & leaking', () => {
		fc.assert(
			fc.property(
				fc.string({ unit: 'binary' }),
				fc.webUrl({ withQueryParameters: true, withFragments: true }),
				fc.stringMatching(/^nks_[0-9a-f]{48}$/),
				(name, origin, token) => {
					const href = buildDashboardConnectUrl({
						...base,
						siteOrigin: origin,
						token,
						siteName: name
					});
					const url = new URL(href);
					expect(url.search).toBe('');
					expect(href.split('#')).toHaveLength(2);
					const fragment = href.split('#')[1];
					const parts = fragment.split('&');
					expect(parts).toHaveLength(3);
					expect(parts.map((p) => p.split('=')[0])).toEqual(['site', 'token', 'name']);
					const params = new URLSearchParams(url.hash.slice(1));
					expect(params.get('site')).toBe(origin);
					expect(params.get('token')).toBe(token);
					expect(params.get('name')).toBe(name);
				}
			)
		);
	});
});
