import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Source contracts for the WCAG 2.2 rules a stylesheet decides (docs/ACCESSIBILITY.md).
 * The rendered checks live in tests/e2e/accessibility*.test.ts; these fail fast, with no
 * browser, when someone deletes the rule.
 */
const css = readFileSync('src/app.css', 'utf8');
const richText = readFileSync('src/lib/components/RichTextEditor.svelte', 'utf8');

describe('global accessibility rules in app.css', () => {
	it('shows a focus ring on :focus-visible (2.4.7)', () => {
		expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid/);
	});

	it('keeps a focused control out from under the sticky header (2.4.11)', () => {
		expect(css).toMatch(/html\s*\{[^}]*scroll-padding-top:/);
	});

	it('stops every animation, transition and smooth scroll under prefers-reduced-motion', () => {
		const block = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*,[^{]*\{([^}]*)\}/.exec(
			css
		)?.[1];
		expect(block, 'one global reduced-motion rule').toBeTruthy();
		expect(block).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
		expect(block).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
		expect(block).toMatch(/scroll-behavior:\s*auto\s*!important/);
	});

	it('keeps the focus ring and a control border under forced colours (1.4.11)', () => {
		const block = /@media \(forced-colors: active\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
		expect(block).toMatch(/:focus-visible/);
		expect(block).toMatch(/border:\s*1px solid ButtonText/);
	});

	it('underlines a link inside running text (1.4.1)', () => {
		expect(css).toMatch(/p a:not\(\.btn\)[^{]*\{[^}]*text-decoration:\s*underline/);
	});

	it('lets a long heading word wrap instead of scrolling the page sideways (1.4.10)', () => {
		expect(css).toMatch(/h1,\s*h2,\s*h3\s*\{[^}]*overflow-wrap:\s*anywhere/);
	});

	it('has a screen-reader-only utility', () => {
		expect(css).toMatch(/\.sr-only\s*\{/);
	});
});

describe('rich text', () => {
	it('gives the editing area a name (4.1.2)', () => {
		expect(richText).toMatch(/'aria-label': label/);
	});

	it('asks for alt text before an uploaded image goes in (1.1.1)', () => {
		expect(richText).toContain('altTextProblem');
		expect(richText).not.toMatch(/alt:\s*file\.name/);
	});
});
