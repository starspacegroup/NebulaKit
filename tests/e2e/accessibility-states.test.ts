import { expect, test, type Locator, type Page } from '@playwright/test';
import { format, runAxe } from '../a11y/axe';
import { ensureSeed, resolve } from '../a11y/seed';
import { auditedUrls, needsSignIn } from '../a11y/routes';

/**
 * The behavioural half of the accessibility gate (docs/ACCESSIBILITY.md): what a page does
 * once someone uses it. axe scans each of these states, and the WCAG 2.2 rules axe cannot
 * decide are asserted directly: focus handling, target size, reflow, text spacing, titles.
 */

async function open(page: Page, url: string, theme: 'light' | 'dark' = 'light') {
	await page.addInitScript((t) => localStorage.setItem('theme-preference', t), theme);
	await page.goto(url, { waitUntil: 'networkidle' });
	await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** Click until the handler (attached on hydration) takes, as the other e2e tests do. */
async function clickUntil(trigger: Locator, shown: Locator) {
	await expect(async () => {
		await trigger.click();
		await expect(shown).toBeVisible({ timeout: 1500 });
	}).toPass({ timeout: 20000 });
}

async function expectClean(page: Page, label: string, include?: string) {
	const findings = await runAxe(page, { include });
	expect(findings, `${label}\n${format(findings)}`).toEqual([]);
}

/** Is keyboard focus inside this dialog (or on it)? Focus may also rest on the browser's own
 * chrome, which shows as <body> here: that is how a native modal dialog hands Tab back to the
 * browser, and it is not a trap. Focus on anything else on the page is a leak. */
const focusIn = (dialog: Locator) =>
	dialog.evaluate((d) => {
		const a = document.activeElement;
		return d.contains(a);
	});
const focusLeaked = (dialog: Locator) =>
	dialog.evaluate((d) => {
		const a = document.activeElement;
		return !!a && a !== document.body && !d.contains(a);
	});

for (const theme of ['light', 'dark'] as const) {
	test.describe(`interactive states, ${theme}`, () => {
		test.use({ colorScheme: theme });

		const overlays = [
			{ id: 'dialog', trigger: 'Delete project…', role: 'dialog' },
			{ id: 'alert-dialog', trigger: 'Delete project…', role: 'alertdialog' },
			{ id: 'sheet', trigger: 'Filters', role: 'dialog' },
			{ id: 'shortcut-help', trigger: 'Show shortcuts', role: 'dialog' },
			{ id: 'dialog-host', trigger: 'Type to confirm…', role: 'dialog' },
			{ id: 'dialog-host', trigger: 'Prompt…', role: 'dialog' },
			{ id: 'dialog-host', trigger: 'Alert…', role: 'alertdialog' }
		];
		for (const o of overlays) {
			test(`${o.id} "${o.trigger}": axe, focus moves in, stays in, Escape closes and restores`, async ({
				page
			}) => {
				await open(page, '/components', theme);
				const trigger = page.locator(`#${o.id}`).getByRole('button', { name: o.trigger }).first();
				const dialog = page.locator('dialog[open]').first();
				await clickUntil(trigger, dialog);
				await expect(dialog).toHaveAccessibleName(/.+/);
				await expectClean(page, `${o.id} open`);
				expect(await focusIn(dialog), 'focus moves into the dialog').toBe(true);
				await expect(dialog).toHaveAttribute('aria-labelledby', /.+/);
				// No leaking to the page behind: Tab around more times than there are controls.
				for (let i = 0; i < 12; i++) {
					await page.keyboard.press('Tab');
					expect(await focusLeaked(dialog), `Tab ${i + 1} leaves the dialog for the page`).toBe(
						false
					);
				}
				if (await focusLeaked(dialog)) throw new Error('focus is outside the dialog');
				await dialog.locator('button').first().focus();
				await page.keyboard.press('Escape');
				await expect(dialog).toBeHidden();
				await expect(trigger, 'focus returns to the control that opened it').toBeFocused();
			});
		}

		test('a prompt with a bad answer shows an announced error tied to its field', async ({
			page
		}) => {
			await open(page, '/components', theme);
			const trigger = page.locator('#dialog-host').getByRole('button', { name: 'Prompt…' });
			const dialog = page.locator('dialog[open]').first();
			await clickUntil(trigger, dialog);
			const input = dialog.getByRole('textbox');
			await input.fill('');
			const error = dialog.getByRole('alert');
			await expect(error).toBeVisible();
			await expect(input).toHaveAttribute('aria-invalid', 'true');
			const describedby = await input.getAttribute('aria-describedby');
			expect(describedby).toBeTruthy();
			await expect(page.locator(`#${describedby!.split(' ').pop()}`)).toHaveText(/required/i);
			await expectClean(page, 'prompt with error');
		});

		test('toasts are announced from a live region and pass axe', async ({ page }) => {
			await open(page, '/components', theme);
			const region = page.getByRole('region', { name: 'Notifications' });
			await expect(region.locator('[aria-live]')).toHaveCount(1);
			const info = page.locator('#toaster').getByRole('button', { name: 'Info' });
			await expect(async () => {
				await info.click();
				await expect(region.getByText('Heads up')).toBeVisible({ timeout: 1500 });
			}).toPass({ timeout: 20000 });
			await expectClean(page, 'toast shown');
		});

		test('command palette opens with Ctrl+K, passes axe, closes with Escape', async ({ page }) => {
			await open(page, '/', theme);
			const palette = page.getByRole('dialog');
			await expect(async () => {
				await page.keyboard.press('Control+k');
				await expect(palette).toBeVisible({ timeout: 1500 });
			}).toPass({ timeout: 20000 });
			await expectClean(page, 'command palette');
			await page.keyboard.press('Escape');
			await expect(palette).toBeHidden();
		});

		test('the shortcut help opens with ? and passes axe', async ({ page }) => {
			await open(page, '/', theme);
			const help = page.getByRole('dialog');
			await expect(async () => {
				await page.keyboard.press('Shift+/');
				await expect(help).toBeVisible({ timeout: 1500 });
			}).toPass({ timeout: 20000 });
			await expectClean(page, 'shortcut help');
			await page.keyboard.press('Escape');
			await expect(help).toBeHidden();
		});

		test('open menus, tabs, switch and popover pass axe', async ({ page }) => {
			test.setTimeout(90_000);
			await open(page, '/components', theme);
			await page.waitForLoadState('networkidle');

			const menubar = page.locator('#menubar').getByRole('menuitem').first();
			await clickUntil(menubar, page.locator('#menubar').getByRole('menu'));
			await expectClean(page, 'menubar open', '#menubar');
			await page.keyboard.press('Escape');

			const dropdown = page.locator('#dropdown-menu').getByRole('button').first();
			await dropdown.click();
			await expectClean(page, 'dropdown menu open', '#dropdown-menu');
			await page.keyboard.press('Escape');

			const ctx = page.locator('#context-menu button').first();
			await ctx.focus();
			await page.keyboard.press('Shift+F10');
			await expectClean(page, 'context menu open', '#context-menu');
			await page.keyboard.press('Escape');

			const tabs = page.locator('#tabs').getByRole('tab');
			await tabs.nth(1).click();
			await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
			await expectClean(page, 'second tab selected');

			const sw = page.locator('#switch').getByRole('switch').first();
			const before = await sw.isChecked();
			await page.locator('#switch').getByText('Notifications', { exact: true }).click();
			expect(await sw.isChecked()).toBe(!before);
			await expectClean(page, 'switch toggled');

			await page.locator('#popover').getByRole('button').first().click();
			await expectClean(page, 'popover open', '#popover');
		});

		test('a rejected sign-in announces its error', async ({ page }) => {
			await open(page, '/auth/login', theme);
			await page.getByLabel(/email/i).first().fill('nobody@example.com');
			await page
				.getByLabel(/^password/i)
				.first()
				.fill('wrong-password-123');
			await page
				.getByRole('button', { name: /sign in/i })
				.last()
				.click();
			const error = page.getByRole('alert').filter({ hasText: /.+/ });
			await expect(error.first()).toBeVisible({ timeout: 15000 });
			await expectClean(page, 'sign-in error');
		});
	});
}

/* ---- hand-built admin modals (the `modal` action in $lib/utils/a11y) ---- */

test.describe('admin modals', () => {
	const cases = [
		{ url: '/admin/ai-keys', trigger: 'Add AI Key', title: /add new ai key/i },
		{ url: '/admin/cms', trigger: 'New Content Type', title: /new content type/i }
	];
	for (const c of cases) {
		test(`${c.url}: "${c.trigger}" opens a labelled modal that traps focus and gives it back`, async ({
			page
		}) => {
			await page.goto('/api/auth/dev-simulate?provider=github&role=superadmin');
			await open(page, c.url);
			const trigger = page.getByRole('button', { name: c.trigger }).first();
			const dialog = page.getByRole('dialog', { name: c.title });
			await clickUntil(trigger, dialog);
			await expect(dialog).toHaveAttribute('aria-modal', 'true');
			await expectClean(page, `${c.url} modal`);
			for (let i = 0; i < 40; i++) {
				await page.keyboard.press('Tab');
				expect(await focusLeaked(dialog), `Tab ${i + 1} leaves the modal`).toBe(false);
			}
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
			await expect(trigger).toBeFocused();
		});
	}
});

/* ---- page-wide WCAG 2.2 checks, over every audited public page ---- */

const publicPages = () =>
	auditedUrls().filter((u) => !needsSignIn(u.route) && !u.url.includes('{'));

test.describe('reflow and text spacing (1.4.10, 1.4.12)', () => {
	test.use({ viewport: { width: 320, height: 640 } });
	for (const { url } of publicPages()) {
		test(`${url} reflows at 320px and survives the text-spacing override`, async ({ page }) => {
			test.setTimeout(60_000);
			await open(page, resolveSync(url));
			const sideways = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(sideways, 'scrolls sideways at 320px').toBeLessThanOrEqual(0);

			// The 1.4.12 override, applied as an author stylesheet.
			await page.addStyleTag({
				content: `* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
					p { margin-bottom: 2em !important; }`
			});
			const clipped = await page.evaluate(() => {
				const out: string[] = [];
				for (const el of document.querySelectorAll('body *')) {
					if (
						!el.textContent?.trim() ||
						el.closest('[aria-hidden="true"], .sr-only, .visually-hidden, pre, svg')
					)
						continue;
					const cs = getComputedStyle(el);
					if (cs.display === 'none' || cs.visibility === 'hidden') continue;
					const hides = (v: string) => v === 'hidden' || v === 'clip';
					// Only text inside a box that hides overflow can be lost to taller text.
					if (hides(cs.overflowY) && el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 0) {
						if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') continue;
						if ([...el.children].every((c) => !c.textContent?.trim())) {
							out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
						}
					}
				}
				return out.slice(0, 5);
			});
			expect(clipped, 'text is clipped under the 1.4.12 spacing').toEqual([]);
		});
	}
});

// Static pages only; a `{placeholder}` page is covered by the axe gate.
function resolveSync(url: string): string {
	if (url.includes('{')) throw new Error(`placeholder URL in a static check: ${url}`);
	return url;
}

test.describe('titles (2.4.2)', () => {
	test('every audited page has its own <title>', async ({ page, request }) => {
		test.setTimeout(180_000);
		await page.goto('/api/auth/dev-simulate?provider=github&role=superadmin');
		const seed = await ensureSeed(page);
		const seen = new Map<string, string>();
		const dupes: string[] = [];
		for (const { route, url } of auditedUrls()) {
			// Signed-in pages are read with the session; the rest anonymously, since a signed-in
			// visitor is redirected away from the sign-in pages.
			const client = needsSignIn(route) ? page.request : request;
			const res = await client.get(resolve(url, seed), { maxRedirects: 0 });
			if (res.status() >= 300 && res.status() < 400) continue; // the target page is audited itself
			const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(await res.text())?.[1]?.trim() ?? '';
			expect(title, `${url} needs a title`).not.toBe('');
			// Two samples of one dynamic route (a list and its shared view) may read alike.
			if (url.includes('{') || route.includes('[')) continue;
			const prior = seen.get(title);
			if (prior) dupes.push(`${url} and ${prior}: "${title}"`);
			seen.set(title, url);
		}
		expect(dupes, 'two pages share a title').toEqual([]);
	});
});

test.describe('focus (2.4.7, 2.4.11), keyboard traps (2.1.2) and target size (2.5.8)', () => {
	test.use({ viewport: { width: 1280, height: 800 } });
	const pages = ['/', '/shop', '/contact', '/auth/login', '/components', '/documentation'];

	for (const url of pages) {
		test(`${url}: Tab shows every focus, never hides it under the header, never traps`, async ({
			page
		}) => {
			test.setTimeout(120_000);
			await open(page, url);
			const seen = new Set<string>();
			const problems: string[] = [];
			const limit = 120;
			for (let i = 0; i < limit; i++) {
				await page.keyboard.press('Tab');
				const info = await page.evaluate(() => {
					const el = document.activeElement as HTMLElement | null;
					if (!el || el === document.body) return null;
					const r = el.getBoundingClientRect();
					const cs = getComputedStyle(el);
					const ring =
						(cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) ||
						cs.boxShadow !== 'none';
					const sel = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).split(' ')[0]}|${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 24)}`;
					// Is the focused element's centre painted by the element itself, not covered?
					let obscured = false;
					if (r.width > 0 && r.height > 0) {
						const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1);
						const y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1);
						const hit = document.elementFromPoint(x, y);
						obscured = !!hit && !el.contains(hit) && !hit.contains(el);
					}
					return { sel, ring, obscured, visible: r.width > 0 && r.height > 0 };
				});
				if (!info) continue;
				if (seen.has(info.sel) && seen.size > 3) {
					// Wrapped round to the start: a full cycle and no trap.
					break;
				}
				seen.add(info.sel);
				if (!info.ring) problems.push(`no visible focus: ${info.sel}`);
				if (info.obscured) problems.push(`focus obscured: ${info.sel}`);
			}
			expect(seen.size, 'Tab reaches controls').toBeGreaterThan(3);
			expect(problems).toEqual([]);
		});

		test(`${url}: interactive targets are at least 24x24 CSS px (or spaced)`, async ({ page }) => {
			await open(page, url);
			const small = await page.evaluate(() => {
				const sel =
					'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [role=radio], [tabindex]:not([tabindex="-1"])';
				const els = [...document.querySelectorAll<HTMLElement>(sel)].filter((el) => {
					const r = el.getBoundingClientRect();
					const cs = getComputedStyle(el);
					return (
						r.width > 0 &&
						r.height > 0 &&
						cs.visibility !== 'hidden' &&
						!el.closest('[aria-hidden="true"]') &&
						!el.closest('.sr-only, .visually-hidden')
					);
				});
				const rects = els.map((el) => el.getBoundingClientRect());
				const out: string[] = [];
				els.forEach((el, i) => {
					const r = rects[i];
					if (r.width >= 24 && r.height >= 24) return;
					// Exception: an inline link inside a sentence.
					const cs = getComputedStyle(el);
					if (
						el.tagName === 'A' &&
						cs.display === 'inline' &&
						el.closest('p, li, dd, td, figcaption')
					)
						return;
					// Exception: a 24px circle on its centre touches no other target.
					const cx = r.left + r.width / 2;
					const cy = r.top + r.height / 2;
					const clash = rects.some((o, j) => {
						if (j === i || els[j].contains(el) || el.contains(els[j])) return false;
						const nx = Math.max(o.left, Math.min(cx, o.right));
						const ny = Math.max(o.top, Math.min(cy, o.bottom));
						return Math.hypot(nx - cx, ny - cy) < 12;
					});
					if (!clash) return;
					out.push(
						`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`
					);
				});
				return out.slice(0, 8);
			});
			expect(small).toEqual([]);
		});
	}
});

test.describe('reduced motion (2.3.3)', () => {
	test('with reduced motion asked for, nothing keeps animating', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await open(page, '/');
		const running = await page.evaluate(() =>
			document
				.getAnimations()
				.filter((a) => {
					const t = a.effect?.getComputedTiming();
					return t && (t.iterations === Infinity || (t.duration as number) > 50);
				})
				.map((a) => (a as CSSAnimation).animationName ?? a.id ?? 'animation')
		);
		expect(running).toEqual([]);
	});
});

test.describe('forced colours (1.4.11)', () => {
	test('controls and the focus ring stay visible with forced colours on', async ({ page }) => {
		await page.emulateMedia({ forcedColors: 'active' });
		await open(page, '/contact');
		const input = page.getByLabel(/email/i).first();
		await input.focus();
		const style = await input.evaluate((el) => {
			const cs = getComputedStyle(el);
			return {
				outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0,
				border: cs.borderStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0
			};
		});
		expect(style.outline || style.border).toBe(true);
		await expectClean(page, 'forced colours /contact');
	});
});
