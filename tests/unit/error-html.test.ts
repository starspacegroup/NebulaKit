import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('src/error.html', 'utf8');

function luminance(hex: string) {
	const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
	const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};
const vars = (block: string) =>
	Object.fromEntries(
		[...block.matchAll(/--(error-[a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]])
	);

describe('src/error.html (shown when the app cannot render)', () => {
	it('uses the SvelteKit placeholders and is a complete page', () => {
		expect(html).toContain('%sveltekit.status%');
		expect(html).toMatch(/<html lang="en">/);
		expect(html).toContain('width=device-width');
		expect(html).toContain('noindex');
		expect(html).toContain('href="/"');
	});
	it('is self-contained: no scripts or files loaded from anywhere', () => {
		expect(html).not.toMatch(/<script[^>]+src=/i);
		expect(html).not.toMatch(/<link[^>]+href=/i);
		expect(html).not.toMatch(/https?:\/\//);
		expect(html).not.toMatch(/url\(/);
	});
	it('does not print the raw error message to visitors', () => {
		expect(html).not.toContain('%sveltekit.error.message%');
	});
	it('keeps AA text contrast in light and dark', () => {
		const light = vars(html.slice(html.indexOf(':root {'), html.indexOf('@media')));
		const dark = vars(html.slice(html.indexOf('@media'), html.indexOf('* {')));
		for (const v of [light, dark]) {
			expect(ratio(v['error-fg'], v['error-bg'])).toBeGreaterThanOrEqual(4.5);
			expect(ratio(v['error-muted'], v['error-bg'])).toBeGreaterThanOrEqual(4.5);
			expect(ratio(v['error-accent-fg'], v['error-accent'])).toBeGreaterThanOrEqual(4.5);
			expect(ratio(v['error-accent'], v['error-bg'])).toBeGreaterThanOrEqual(3);
		}
	});
});
