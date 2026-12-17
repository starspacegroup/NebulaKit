# Theme System Documentation

## 🎨 Overview

NebulaKit uses a comprehensive CSS custom properties (CSS variables) system for theming. **All colors, spacing, typography, and design tokens MUST use CSS variables** - never hardcode values.

## 🚨 Critical Rules

### 1. NEVER Hardcode Colors

**❌ WRONG:**

```svelte
<style>
	.button {
		background-color: #0066cc;
		color: white;
		border: 1px solid #ddd;
	}
</style>
```

**✅ CORRECT:**

```svelte
<style>
	.button {
		background-color: var(--color-primary);
		color: var(--color-background);
		border: 1px solid var(--color-border);
	}
</style>
```

### 2. Use Variables for ALL Color References

This includes:

- Background colors
- Text colors
- Border colors
- Shadow colors
- SVG fill/stroke
- Pseudo-elements (::before, ::after)
- Hover/focus/active states
- Placeholder text
- Selection highlights

### 3. Maintain WCAG AA Contrast Standards

All text/background combinations must meet:

- **4.5:1** minimum for normal text
- **3:1** minimum for large text (18pt+)
- Run `bun run validate:contrast` to check

## 📋 Available CSS Variables

### Colors

#### Light Theme (default)

```css
/* Primary colors */
--color-primary: #0066cc; /* Main brand color */
--color-primary-hover: #0052a3; /* Hover state */
--color-secondary: #6366f1; /* Secondary accent */
--color-secondary-hover: #4f46e5; /* Secondary hover */

/* Backgrounds */
--color-background: #ffffff; /* Page background */
--color-surface: #f8f9fa; /* Cards, panels */
--color-surface-hover: #e9ecef; /* Surface hover state */

/* Text */
--color-text: #1a1a1a; /* Primary text */
--color-text-secondary: #5a6169; /* Secondary text (WCAG AA: 5.95:1) */

/* Borders */
--color-border: #dee2e6; /* Borders, dividers */

/* Semantic colors */
--color-error: #dc3545; /* Error states */
--color-success: #28a745; /* Success states */
--color-warning: #ffc107; /* Warning states */
```

#### Syntax colours (CodeBlock)

`--code-keyword`, `--code-string`, `--code-comment`, `--code-number`,
`--code-tag`, `--code-attr`, `--code-function`, `--code-variable` and
`--code-punct` colour the tokens in a `CodeBlock`. They are text on
`--color-surface`, so each needs 4.5:1 against it in **both** themes;
`bun run validate:contrast` fails if one does not.

#### Dark Theme

Apply `data-theme="dark"` to `<html>` or any container:

```css
--color-primary: #3b82f6;
--color-background: #0a0a0a;
--color-surface: #1a1a1a;
--color-text: #f8f9fa;
--color-text-secondary: #adb5bd;
--color-border: #3a3a3a;
/* ... and more */
```

### Spacing

```css
--spacing-2xs: 0.125rem; /* 2px */
--spacing-xs: 0.25rem; /* 4px */
--spacing-sm: 0.5rem; /* 8px */
--spacing-smd: 0.75rem; /* 12px */
--spacing-md: 1rem; /* 16px */
--spacing-mdl: 1.25rem; /* 20px */
--spacing-lg: 1.5rem; /* 24px */
--spacing-xl: 2rem; /* 32px */
--spacing-2xl: 3rem; /* 48px */
```

### Spacing is enforced

Every `padding`, `margin`, and `gap` uses a token from the scale above. Relative units (`em`, `ch`, `%`,
`vw`), `0`, `auto`, and `1px` hairlines are allowed; a fixed `px` or `rem` length is not.

- `bun run validate:spacing` lists each violation. CI runs it, and so does `tests/unit/spacing-guard.test.ts`.
- `bun run fix:spacing` snaps each one to the nearest token (a tie goes up).
- A line that must stay pixel-exact carries `spacing-ok: <reason>` in a comment on it or the line above.
- `tests/e2e/spacing.test.ts` renders every static page at 360, 768, and 1280 px. It fails when the page
  scrolls sideways, text sits within 8px of the viewport edge, or two lines of text overlap. Add a new
  page to `ROUTES`; `tests/unit/spacing-routes.test.ts` fails if you forget.
- The scale lives in two places that must agree: `src/app.css` and `SCALE` in `scripts/spacing.mjs`.

### Layout Widths

```css
--layout-page-max-width: 2560px; /* page shell: fills the viewport up to a 2K screen */
--layout-prose-max-width: 900px; /* reading measure for long-form text */
--layout-feature-grid-max-width: var(--layout-page-max-width);
--layout-chrome-max-width: var(--layout-page-max-width);
```

`.container`, the admin page shells, and the CMS list page use the page width, so a
wide monitor is filled rather than left with a narrow column down the middle. Long-form
surfaces — `/privacy`, `/terms`, and CMS item pages — use the prose width and stay
centred inside that wider shell; running body text to 2560px is unreadable. Single-purpose
cards (sign in, sign up, reset, setup) keep their own card widths for the same reason.

`/documentation` is a mixed page and does both: the shell takes the page width so its
callout grids, nav and terminal block use the room, while `.docs-section > p`, `> ul`,
`> ol` and `> pre` take the prose width. The child combinator matters — text inside a
callout card must fill its grid track, not stop at 900px.

### Page layout utilities

A page fills the screen it is given. Three classes in `src/app.css` do the work, so a page
needs no width rules of its own:

- `.page-fill` on the page root: full width up to `--layout-page-max-width`, with the side
  gutter `--layout-gutter` (it grows from `--spacing-md` on a phone to `--spacing-2xl` on a
  wide monitor). Give the root its own `padding-block`. Do not give it a `max-width`.
- `.fit-grid`: as many columns as fit, none narrower than `--fit-min` (default `24rem`; set
  it on the element in the page's CSS). Use it for cards, systems, lists of records.
- `.split`: a main column and a side column from 1024px up (cart and checkout, a list and its
  settings). `--split-aside-min` and `--split-aside-max` size the side column. One column on
  a phone.

The failure this prevents: a form or list in a 700px strip on a 2560px screen, with empty
space either side. Check a new page at 2560px wide, and at phone width. A single-purpose card
or a block of running text may stay narrow, and `tests/unit/layout-width.test.ts` makes the
page say why.

Give a new page one of the two tokens rather than a fresh pixel value.
`tests/unit/layout-width.test.ts` fails if a shell goes back to a hardcoded cap.

Grids that fill the shell need a column step for the extra room — the home feature grid
and the CMS list grid each add one at `min-width: 1920px`, so cards multiply instead of
stretching.

### Border Radius

```css
--radius-sm: 0.25rem; /* 4px */
--radius-md: 0.5rem; /* 8px */
--radius-lg: 0.75rem; /* 12px */
--radius-xl: 1rem; /* 16px */
```

### Shadows

```css
--shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.05);
--shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1);
--shadow-lg: 0 10px 15px -3px rgb(0 0 0 / 0.1);
--shadow-xl: 0 20px 25px -5px rgb(0 0 0 / 0.1);
```

### Typography

```css
--font-sans: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
--font-mono: 'Fira Code', 'Cascadia Code', Consolas, Monaco, monospace;
```

### Transitions

```css
--transition-fast: 150ms ease;
--transition-base: 250ms ease;
--transition-slow: 350ms ease;
```

## 🎯 Common Patterns

### Buttons

```svelte
<style>
	.button {
		background-color: var(--color-primary);
		color: var(--color-background);
		border: none;
		border-radius: var(--radius-md);
		padding: var(--spacing-sm) var(--spacing-md);
		transition: background-color var(--transition-fast);
	}

	.button:hover {
		background-color: var(--color-primary-hover);
	}

	.button:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 2px;
	}
</style>
```

### Cards

```svelte
<style>
	.card {
		background-color: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--spacing-lg);
		box-shadow: var(--shadow-sm);
		color: var(--color-text);
	}

	.card:hover {
		background-color: var(--color-surface-hover);
	}
</style>
```

### Form Inputs

```svelte
<style>
	input {
		background-color: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		padding: var(--spacing-sm) var(--spacing-md);
		transition: border-color var(--transition-fast);
	}

	input:focus {
		border-color: var(--color-primary);
		outline: none;
	}

	input::placeholder {
		color: var(--color-text-secondary);
	}
</style>
```

## 🧪 Testing Contrast

### Manual Testing

1. **Run validation script:**

   ```bash
   bun run validate:contrast
   ```

2. **Online tools:**
   - https://contrast-ratio.com
   - https://webaim.org/resources/contrastchecker/

### Automated Testing

All theme colors are validated in `tests/unit/theme-contrast.test.ts`:

```typescript
import { validateThemeContrast } from '$lib/utils/contrast';

const result = validateThemeContrast(theme, 'my-theme');
expect(result.isValid).toBe(true);
```

## 🎨 Minimalist Design Principles

### Visual Hierarchy Through Simplicity

1. **Clean interfaces** - Remove unnecessary decorations
2. **Generous whitespace** - Use `var(--spacing-*)` consistently
3. **Subtle borders** - Prefer `1px` with `var(--color-border)`
4. **Minimal shadows** - Use `var(--shadow-sm)` or `var(--shadow-md)` sparingly
5. **Simple animations** - Use transitions for smoothness, not flash
6. **Typography first** - Let size and weight create structure
7. **Icon-first** - Clear icons over text when appropriate
8. **Consistent spacing** - Maintain rhythm using spacing scale

### Example: Minimalist Card

```svelte
<style>
	.card {
		/* Simple background and border */
		background-color: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);

		/* Generous padding */
		padding: var(--spacing-lg);

		/* Subtle shadow */
		box-shadow: var(--shadow-sm);

		/* Smooth transitions */
		transition: box-shadow var(--transition-base);
	}

	.card:hover {
		/* Subtle elevation on hover */
		box-shadow: var(--shadow-md);
	}

	.card-title {
		/* Typography creates hierarchy */
		font-size: 1.25rem;
		font-weight: 600;
		color: var(--color-text);
		margin-bottom: var(--spacing-md);
	}

	.card-content {
		/* Generous line height for readability */
		line-height: 1.6;
		color: var(--color-text);
	}
</style>
```

## 🔧 Adding New Theme Colors

1. **Add to `src/app.css`:**

```css
:root {
	--color-my-new-color: #123456;
}

[data-theme='dark'] {
	--color-my-new-color: #654321;
}
```

2. **Validate contrast:**

Update `scripts/validate-theme-contrast.cjs` if it's a text color:

```javascript
const themes = {
	light: {
		// ... existing colors
		myNewColor: '#123456'
	}
};
```

Run: `bun run validate:contrast`

3. **Update TypeScript types:**

Add to `src/lib/utils/contrast.ts` if needed:

```typescript
export interface ThemeColors {
	// ... existing
	myNewColor?: string;
}
```

## ✅ Checklist for Theme-Aware Components

- [ ] All colors use CSS variables (no hardcoded hex/rgb/hsl)
- [ ] Component tested in both light and dark themes
- [ ] Hover/focus states use theme variables
- [ ] Text meets WCAG AA contrast (4.5:1)
- [ ] Borders use `var(--color-border)`
- [ ] Shadows use theme shadow variables
- [ ] Spacing uses theme spacing variables
- [ ] Transitions use theme transition variables

## 🚀 Quick Reference

**Need a color?** → Check `src/app.css` first  
**Color doesn't exist?** → Add to `app.css` for both themes  
**Check contrast?** → `bun run validate:contrast`
**Test component?** → Toggle theme in app (Ctrl+K → "toggle theme")  
**Documentation?** → You're reading it! 📚

---

**Remember:** Theme consistency is not optional. Using CSS variables everywhere ensures:

- ✅ Dark mode works automatically
- ✅ Consistent brand colors
- ✅ Easy theme updates
- ✅ Accessible contrast ratios
- ✅ Professional, cohesive UI
