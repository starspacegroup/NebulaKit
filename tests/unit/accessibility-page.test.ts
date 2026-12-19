import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { SITEMAP_ROUTES } from '../../src/lib/agent-discovery';
import { isReachableWhileGated } from '../../src/lib/server/site-mode';
import { site } from '../../src/lib/site.config';
import Page from '../../src/routes/accessibility/+page.svelte';
import Footer from '../../src/lib/components/Footer.svelte';

describe('the accessibility statement', () => {
	it('names the standard, and does not claim certification', () => {
		render(Page);
		expect(
			screen.getByRole('heading', { level: 1, name: /accessibility statement/i })
		).toBeTruthy();
		const text = document.body.textContent ?? '';
		expect(text).toMatch(/WCAG\) 2\.2, Level AA/);
		expect(text).toMatch(/not a certificate/i);
		expect(text).not.toMatch(/fully (compliant|accessible)|100% (compliant|accessible)/i);
	});

	it('says when it was last updated', () => {
		render(Page);
		expect(screen.getByText(/last updated: [A-Z][a-z]+ \d{1,2}, \d{4}/i)).toBeTruthy();
	});

	it('tells people how to report a barrier: the contact form and the issue tracker', () => {
		render(Page);
		expect(screen.getByRole('link', { name: /contact form/i }).getAttribute('href')).toBe(
			'/contact'
		);
		expect(screen.getByRole('link', { name: /open an issue/i }).getAttribute('href')).toBe(
			`https://github.com/${site.repo}/issues`
		);
	});

	it('is in the sitemap, reachable while the coming-soon gate is on, and linked from the footer', () => {
		expect(SITEMAP_ROUTES.map((r) => r.path)).toContain('/accessibility');
		expect(isReachableWhileGated('/accessibility')).toBe(true);
		render(Footer);
		expect(screen.getByRole('link', { name: /^accessibility$/i }).getAttribute('href')).toBe(
			'/accessibility'
		);
	});
});
