# Test-Driven Development (TDD) Workflow

This guide demonstrates the TDD workflow for NebulaKit development.

## 🎯 The TDD Cycle

```
┌─────────────┐
│   RED       │  1. Write a failing test
│ (Test Fail) │
└──────┬──────┘
       │
       ▼
┌─────────────┐
│   GREEN     │  2. Write minimal code to pass
│ (Test Pass) │
└──────┬──────┘
       │
       ▼
┌─────────────┐
│  REFACTOR   │  3. Improve code quality
│ (Optimize)  │
└──────┬──────┘
       │
       └─────────┐
                 ▼
              REPEAT
```

## 📝 Step-by-Step Example

Let's implement a simple user validation utility using TDD.

### Step 1: RED - Write the Failing Test

**File**: `src/lib/utils/validation.test.ts`

```typescript
import { describe, it, expect } from 'vitest';
import { isValidEmail, isValidPassword } from './validation';

describe('Email Validation', () => {
	it('should accept valid email addresses', () => {
		expect(isValidEmail('user@example.com')).toBe(true);
		expect(isValidEmail('test.user@domain.co.uk')).toBe(true);
	});

	it('should reject invalid email addresses', () => {
		expect(isValidEmail('invalid')).toBe(false);
		expect(isValidEmail('user@')).toBe(false);
		expect(isValidEmail('@domain.com')).toBe(false);
		expect(isValidEmail('')).toBe(false);
	});
});

describe('Password Validation', () => {
	it('should accept strong passwords', () => {
		expect(isValidPassword('MyP@ssw0rd123')).toBe(true);
	});

	it('should reject weak passwords', () => {
		expect(isValidPassword('weak')).toBe(false);
		expect(isValidPassword('12345678')).toBe(false);
		expect(isValidPassword('noNumbers!')).toBe(false);
	});

	it('should require minimum 8 characters', () => {
		expect(isValidPassword('Short1!')).toBe(false);
		expect(isValidPassword('LongEnough1!')).toBe(true);
	});
});
```

**Run the test** (it should fail):

```bash
bun run test
```

Expected output: ❌ Module not found errors

### Step 2: GREEN - Write Minimal Code to Pass

**File**: `src/lib/utils/validation.ts`

```typescript
/**
 * Validates email address format
 */
export function isValidEmail(email: string): boolean {
	if (!email || typeof email !== 'string') {
		return false;
	}

	const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	return emailRegex.test(email);
}

/**
 * Validates password strength
 * Requirements: minimum 8 characters, at least one number, one letter, one special char
 */
export function isValidPassword(password: string): boolean {
	if (!password || typeof password !== 'string') {
		return false;
	}

	if (password.length < 8) {
		return false;
	}

	const hasNumber = /\d/.test(password);
	const hasLetter = /[a-zA-Z]/.test(password);
	const hasSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password);

	return hasNumber && hasLetter && hasSpecial;
}
```

**Run the test** (should pass):

```bash
bun run test
```

Expected output: ✅ All tests passing

### Step 3: REFACTOR - Improve Code Quality

**File**: `src/lib/utils/validation.ts` (refactored)

```typescript
/**
 * Regular expressions for validation
 */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_PATTERNS = {
	number: /\d/,
	letter: /[a-zA-Z]/,
	special: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/
};

/**
 * Validates email address format
 * @param email - Email address to validate
 * @returns True if email is valid, false otherwise
 */
export function isValidEmail(email: string): boolean {
	if (!email || typeof email !== 'string') {
		return false;
	}

	return EMAIL_REGEX.test(email.trim());
}

/**
 * Validates password strength
 * Requirements:
 * - Minimum 8 characters
 * - At least one number
 * - At least one letter
 * - At least one special character
 *
 * @param password - Password to validate
 * @returns True if password meets requirements, false otherwise
 */
export function isValidPassword(password: string): boolean {
	if (!password || typeof password !== 'string') {
		return false;
	}

	if (password.length < PASSWORD_MIN_LENGTH) {
		return false;
	}

	return Object.values(PASSWORD_PATTERNS).every((pattern) => pattern.test(password));
}
```

**Run tests again** (should still pass):

```bash
bun run test
```

Expected output: ✅ All tests passing

**Check coverage**:

```bash
bun run test:coverage
```

Expected: the suite passes and all global metrics remain at or above 95%

## 🔄 Component Example: TDD for Svelte Component

### Step 1: RED - Write Component Test

**File**: `src/lib/components/EmailInput.test.ts`

```typescript
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import EmailInput from './EmailInput.svelte';

describe('EmailInput', () => {
	it('should render email input field', () => {
		render(EmailInput);
		const input = screen.getByRole('textbox', { name: /email/i });
		expect(input).toBeInTheDocument();
		expect(input).toHaveAttribute('type', 'email');
	});

	it('should show error for invalid email', async () => {
		render(EmailInput);
		const input = screen.getByRole('textbox', { name: /email/i });

		await fireEvent.input(input, { target: { value: 'invalid' } });
		await fireEvent.blur(input);

		const error = screen.getByText(/invalid email/i);
		expect(error).toBeInTheDocument();
	});

	it('should not show error for valid email', async () => {
		render(EmailInput);
		const input = screen.getByRole('textbox', { name: /email/i });

		await fireEvent.input(input, { target: { value: 'user@example.com' } });
		await fireEvent.blur(input);

		expect(screen.queryByText(/invalid email/i)).not.toBeInTheDocument();
	});

	it('should call onChange callback with value', async () => {
		let receivedValue = '';
		render(EmailInput, {
			props: {
				onChange: (value: string) => {
					receivedValue = value;
				}
			}
		});

		const input = screen.getByRole('textbox', { name: /email/i });
		await fireEvent.input(input, { target: { value: 'test@test.com' } });

		expect(receivedValue).toBe('test@test.com');
	});
});
```

Run test: `bun run test` → ❌ Should fail

### Step 2: GREEN - Implement Component

**File**: `src/lib/components/EmailInput.svelte`

```svelte
<script lang="ts">
	import { isValidEmail } from '$lib/utils/validation';

	export let value = '';
	export let onChange: (value: string) => void = () => {};

	let touched = false;
	let error = '';

	function handleInput(e: Event) {
		const target = e.target as HTMLInputElement;
		value = target.value;
		onChange(value);

		if (touched) {
			validate();
		}
	}

	function handleBlur() {
		touched = true;
		validate();
	}

	function validate() {
		if (value && !isValidEmail(value)) {
			error = 'Invalid email address';
		} else {
			error = '';
		}
	}
</script>

<div class="email-input">
	<label for="email"> Email Address </label>
	<input
		id="email"
		type="email"
		bind:value
		on:input={handleInput}
		on:blur={handleBlur}
		aria-invalid={!!error}
		aria-describedby={error ? 'email-error' : undefined}
	/>
	{#if error}
		<span id="email-error" class="error" role="alert">
			{error}
		</span>
	{/if}
</div>

<style>
	.email-input {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	label {
		font-weight: 500;
	}

	input {
		padding: 0.5rem;
		border: 1px solid var(--border-color);
		border-radius: 0.25rem;
	}

	input[aria-invalid='true'] {
		border-color: var(--error-color);
	}

	.error {
		color: var(--error-color);
		font-size: 0.875rem;
	}
</style>
```

Run test: `bun run test` → ✅ Should pass

### Step 3: REFACTOR

Add TypeScript types, improve accessibility, extract styles to CSS variables.

## 🎯 Integration Test Example

### Testing API Endpoints

**File**: `src/routes/api/users/+server.test.ts`

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { GET, POST } from './+server';
import { createMockPlatform } from '../../../../tests/fixtures';

describe('Users API', () => {
	let mockPlatform: ReturnType<typeof createMockPlatform>;

	beforeEach(() => {
		mockPlatform = createMockPlatform();
	});

	describe('GET /api/users', () => {
		it('should return list of users', async () => {
			const request = new Request('http://localhost/api/users');
			const response = await GET({
				request,
				platform: mockPlatform,
				locals: { user: { id: '1' } }
			} as any);

			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.users).toBeDefined();
			expect(Array.isArray(data.users)).toBe(true);
		});

		it('should require authentication', async () => {
			const request = new Request('http://localhost/api/users');

			await expect(async () => {
				await GET({
					request,
					platform: mockPlatform,
					locals: {}
				} as any);
			}).rejects.toThrow();
		});
	});

	describe('POST /api/users', () => {
		it('should create new user', async () => {
			const userData = {
				email: 'new@example.com',
				name: 'New User'
			};

			const request = new Request('http://localhost/api/users', {
				method: 'POST',
				body: JSON.stringify(userData),
				headers: { 'Content-Type': 'application/json' }
			});

			const response = await POST({
				request,
				platform: mockPlatform,
				locals: { user: { id: '1' } }
			} as any);

			expect(response.status).toBe(201);
		});

		it('should validate user data', async () => {
			const invalidData = { email: 'invalid' };

			const request = new Request('http://localhost/api/users', {
				method: 'POST',
				body: JSON.stringify(invalidData),
				headers: { 'Content-Type': 'application/json' }
			});

			await expect(async () => {
				await POST({
					request,
					platform: mockPlatform,
					locals: { user: { id: '1' } }
				} as any);
			}).rejects.toThrow(/validation/i);
		});
	});
});
```

## 🎬 E2E Test Example

**File**: `tests/e2e/user-registration.test.ts`

```typescript
import { test, expect } from '@playwright/test';

test.describe('User Registration Flow', () => {
	test('should complete full registration', async ({ page }) => {
		// Navigate to signup
		await page.goto('/auth/signup');

		// Fill form
		await page.fill('input[type="email"]', 'newuser@example.com');
		await page.fill('input[name="password"]', 'SecureP@ss123');
		await page.fill('input[name="confirmPassword"]', 'SecureP@ss123');

		// Submit
		await page.click('button[type="submit"]');

		// Should redirect to dashboard
		await expect(page).toHaveURL('/dashboard');
		await expect(page.locator('h1')).toContainText('Welcome');
	});

	test('should show validation errors', async ({ page }) => {
		await page.goto('/auth/signup');

		await page.fill('input[type="email"]', 'invalid');
		await page.fill('input[name="password"]', 'weak');
		await page.click('button[type="submit"]');

		await expect(page.locator('text=/invalid email/i')).toBeVisible();
		await expect(page.locator('text=/password.*weak/i')).toBeVisible();
	});
});
```

## 🏃 Running Tests

```bash
# Watch mode during development
bun run test:watch

# Run all tests before commit
bun run test

# Check coverage
bun run test:coverage

# Run E2E tests
bun run test:e2e

# Accessibility (WCAG 2.2 AA): the axe gate in a browser, and the fast unit layer
bun run test:a11y
bun run test:a11y:unit
```

## Accessibility is part of "done"

Every UI change meets WCAG 2.2 AA, and the gate checks it: `bun run check` fails on a Svelte a11y
warning, `tests/unit/a11y-ui-kit.test.ts` runs axe over the UI kit without a browser, and
`bun run test:a11y` runs axe over every page, in both themes, at desktop and phone width.

- A new page needs nothing extra unless it takes a `[param]` (add a sample URL and its seed data to
  `tests/a11y/routes.ts` and `seed.ts`) or cannot be visited (exclude it there, with a reason).
- A new dialog, menu, popover, toast, or form with errors gets a test in
  `tests/e2e/accessibility-states.test.ts`: open it, run axe, check focus goes in, stays in, and comes
  back.
- Write the failing axe finding first, then fix the markup. Do not waive it. A waiver in
  `tests/a11y/allowlist.ts` is one rule on one selector with a written reason.
- Automated tools find only part of WCAG. Before a release, run the manual checklist in
  `docs/ACCESSIBILITY.md`.

## Proof tiers

How much proof a feature gets depends on what a failure costs. Measured 2026-11-05 on real bugs
(a blind property-test run found all four bugs Lean had found, at about a quarter of the cost, and
Dafny proved the shipped TypeScript at about a third of Lean's cost).

1. **Every feature with a rule gets property tests** in the same change: `fast-check` here
   (`proptest` in Rust, `StreamData` in Elixir). Write the rule as "for all inputs, X holds" and let
   the library look for the input that breaks it.
2. **High-stakes cores get a Dafny proof**: auth and permissions, rate limits and lockouts, money,
   cross-user isolation. Keep the rule in a pure module, write it in `dafny/*.dfy`, compile it to
   JavaScript with `bun run build:dafny`, and call the compiled code from the TypeScript. The
   pattern is `dafny/LoginThrottle.dfy` (used by `src/lib/server/login-throttle.ts`), with
   `dafny/PaymentCore.dfy` for money. Say in the plan that the feature is a proof tier 2 feature.
3. **Lean is for designs and maths that are not shipped code** (music laws, protocol models). It is
   rare. Existing Lean proofs stay.

A property test must target the property. A random run over many emails and addresses did not find
a lockout bug: one address could lock any email out, but only by sending failures for one chosen
email again and again. The test that found it hammered a single email from many addresses. When a
rule says "an attacker cannot do X to a victim", generate the attacker and fix the victim; do not
draw both at random.

## 📊 Coverage Reports

After running `bun run test:coverage`, open `coverage/index.html` in your browser to see detailed coverage reports.

## ✅ Best Practices

1. **Always write tests first** - No exceptions
2. **Test behavior, not implementation** - Tests should survive refactoring
3. **Keep tests simple** - One assertion per test when possible
4. **Use descriptive test names** - "should do X when Y happens"
5. **Arrange-Act-Assert** - Structure tests clearly
6. **Mock external dependencies** - Tests should be fast and isolated
7. **Test edge cases** - Empty strings, null, undefined, large numbers
8. **Maintain the enforced 95% floor** - Use coverage reports to find gaps

## 🚫 Common Mistakes

❌ Writing code before tests
❌ Testing implementation details
❌ Skipping edge cases
❌ Ignoring failing tests
❌ Not running tests before commit
❌ Large, complex tests
❌ No assertions in tests

## 📚 Resources

- [Vitest Documentation](https://vitest.dev/)
- [Testing Library Best Practices](https://testing-library.com/docs/queries/about)
- [Playwright Documentation](https://playwright.dev/)

---

**Remember**: Tests are not just verification—they're documentation, design tools, and safety nets. Write them first! 🧪
