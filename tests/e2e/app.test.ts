import { expect, test } from '@playwright/test';

test.describe('Homepage', () => {
	test('should load homepage successfully', async ({ page }) => {
		await page.goto('/');
		await expect(page).toHaveTitle(/NebulaKit/);
	});

	test('should navigate to documentation page via command palette', async ({ page }) => {
		await page.goto('/');

		// Open command palette. The name comes from visually-hidden text, not an
		// aria-label, so match by role and accessible name.
		const commandPaletteBtn = page.getByRole('button', { name: /open command palette/i });
		await expect(commandPaletteBtn).toBeVisible();
		await page.waitForLoadState('networkidle');

		// `networkidle` does not imply hydration: the button paints server-side, so
		// a click that lands before Svelte attaches the handler is silently a no-op
		// and the dialog never appears. Retry the open until it takes.
		const palette = page.locator('[role="dialog"]');
		await expect(async () => {
			await commandPaletteBtn.click();
			await expect(palette).toBeVisible({ timeout: 2000 });
		}).toPass({ timeout: 20000 });

		// Search for documentation
		const searchInput = palette.locator('input[placeholder*="Search"]');
		await searchInput.fill('documentation');

		// Click on the documentation command (scoped to palette)
		const docCommand = palette.locator('button:has-text("Documentation")').first();
		await expect(docCommand).toBeVisible();
		await docCommand.click();

		await expect(page).toHaveURL('/documentation');
	});

	test('should open command palette with keyboard shortcut', async ({ page }) => {
		await page.goto('/');

		// Wait for hydration so the keyboard handler from onMount is registered
		const commandPaletteBtn = page.getByRole('button', { name: /open command palette/i });
		await expect(commandPaletteBtn).toBeVisible();
		await page.waitForLoadState('networkidle');

		// The shortcut is registered in onMount, and `networkidle` does not imply
		// hydration has run — a keypress before then is dropped with no retry.
		const palette = page.locator('[role="dialog"]');
		await expect(async () => {
			await page.keyboard.press('Control+k');
			await expect(palette).toBeVisible({ timeout: 2000 });
		}).toPass({ timeout: 20000 });
	});
});

test.describe('Theme System', () => {
	test('should toggle theme', async ({ page }) => {
		await page.goto('/');
		// The button does nothing until the page has hydrated.
		await page.waitForLoadState('networkidle');

		// Wait for hydration to set initial data-theme
		await page.waitForFunction(() => document.documentElement.hasAttribute('data-theme'), {
			timeout: 10000
		});

		// Find theme switcher button
		const themeSwitcher = page.locator('button[aria-label*="theme" i]').first();
		await expect(themeSwitcher).toBeVisible();
		// The click handler is attached on hydration; a click before then does nothing.
		await page.waitForLoadState('networkidle');

		const initialTheme = await page.locator('html').getAttribute('data-theme');
		await themeSwitcher.click();

		// Wait for theme to change with extended timeout
		await page.waitForFunction(
			(initial) => document.documentElement.getAttribute('data-theme') !== initial,
			initialTheme,
			{ timeout: 15000 }
		);

		const newTheme = await page.locator('html').getAttribute('data-theme');
		expect(['light', 'dark']).toContain(newTheme);
		expect(newTheme).not.toBe(initialTheme);
	});

	test('should persist theme preference', async ({ page, context }) => {
		await page.goto('/');
		// The button does nothing until the page has hydrated.
		await page.waitForLoadState('networkidle');

		// Wait for hydration to set initial data-theme
		await page.waitForFunction(() => document.documentElement.hasAttribute('data-theme'), {
			timeout: 10000
		});

		const themeSwitcher = page.locator('button[aria-label*="theme" i]').first();
		await expect(themeSwitcher).toBeVisible();
		// The click handler is attached on hydration; a click before then does nothing.
		await page.waitForLoadState('networkidle');

		const initialTheme = await page.locator('html').getAttribute('data-theme');

		// Click the theme switcher
		await themeSwitcher.click();

		// Wait for theme to actually change with extended timeout
		// The store subscription and DOM update can take a moment
		await page.waitForFunction(
			(initial) => document.documentElement.getAttribute('data-theme') !== initial,
			initialTheme,
			{ timeout: 15000 }
		);

		const newTheme = await page.locator('html').getAttribute('data-theme');
		expect(['light', 'dark']).toContain(newTheme);
		expect(newTheme).not.toBe(initialTheme);

		// Verify localStorage was updated
		const storedTheme = await page.evaluate(() => localStorage.getItem('theme-preference'));
		expect(storedTheme).toBe(newTheme);

		// Reload page to verify persistence
		await page.reload();

		// Wait for hydration to re-apply the persisted theme
		await page.waitForFunction(() => document.documentElement.hasAttribute('data-theme'), {
			timeout: 10000
		});

		const persistedTheme = await page.locator('html').getAttribute('data-theme');
		expect(persistedTheme).toBe(newTheme);
	});
});

test.describe('Authentication', () => {
	test('should show login page', async ({ page }) => {
		await page.goto('/auth/login');
		await expect(page.locator('h1')).toContainText(/welcome back/i);
	});

	test('should navigate to signup from login', async ({ page }) => {
		await page.goto('/auth/login');
		await page.click('a[href="/auth/signup"]');
		await expect(page).toHaveURL('/auth/signup');
	});

	test('should validate email format', async ({ page }) => {
		await page.goto('/auth/login');

		const emailInput = page.locator('input[type="email"]');
		const submitButton = page.locator('button[type="submit"]');

		await emailInput.fill('invalid-email');
		await submitButton.click();

		// Check for HTML5 validation state
		const validationMessage = await emailInput.evaluate(
			(el: HTMLInputElement) => el.validationMessage
		);
		expect(validationMessage).toBeTruthy();
	});
});
