import { expect, test, type Page } from '@playwright/test';
import { ensureSeed, resolve } from '../a11y/seed';
import { A11Y_WAIVERS } from '../a11y/allowlist';
import { format, runAxe } from '../a11y/axe';
import { auditedUrls, needsSignIn } from '../a11y/routes';

/**
 * The axe gate (docs/ACCESSIBILITY.md): WCAG 2.2 AA, zero violations, every page, light
 * and dark, desktop and phone. The page list comes from the route tree.
 * tests/unit/a11y-route-coverage.test.ts fails when a route is neither audited nor
 * excluded with a reason.
 */
const THEMES = ['light', 'dark'] as const;
const VIEWPORTS = [
	{ name: 'desktop', width: 1280, height: 800 },
	{ name: 'mobile', width: 375, height: 667 }
];

async function signIn(page: Page) {
	await page.goto('/api/auth/dev-simulate?provider=github&role=superadmin');
}

async function prepare(page: Page, theme: string, rawUrl: string, signedIn: boolean) {
	await page.addInitScript((t) => localStorage.setItem('theme-preference', t), theme);
	if (signedIn) await signIn(page);
	const url = rawUrl.includes('{') ? resolve(rawUrl, await ensureSeed(page)) : rawUrl;
	const res = await page.goto(url, { waitUntil: 'networkidle' });
	expect(res?.status() ?? 200, `${url} must render`).toBeLessThan(500);
	await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
	// Let the theme-preload transition class and entry animations finish.
	await page.waitForTimeout(400);
}

for (const theme of THEMES) {
	for (const vp of VIEWPORTS) {
		test.describe(`axe ${theme} ${vp.name}`, () => {
			test.use({ viewport: { width: vp.width, height: vp.height }, colorScheme: theme });
			for (const { route, url } of auditedUrls()) {
				test(url, async ({ page }) => {
					test.setTimeout(90_000);
					await prepare(page, theme, url, needsSignIn(route));
					const findings = await runAxe(page, { route });
					expect(findings, format(findings)).toEqual([]);
				});
			}
		});
	}
}

test.describe('waivers are not stale', () => {
	for (const w of A11Y_WAIVERS) {
		test(`${w.rule} on ${w.route}`, async ({ page }) => {
			await prepare(page, 'light', w.route, needsSignIn(w.route));
			const findings = await runAxe(page, { useWaivers: false });
			const hit = findings.some(
				(f) => f.rule === w.rule && f.nodes.some((n) => n.includes(w.selector))
			);
			expect(hit, `waiver for ${w.rule} ${w.selector} no longer matches: remove it`).toBe(true);
		});
	}
});
