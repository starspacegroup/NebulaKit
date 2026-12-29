import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { focusAfterNavigation } from '../../src/lib/utils/a11y';

const root = join(__dirname, '../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) walk(full, out);
		else if (full.endsWith('.svelte')) out.push(full);
	}
	return out;
}

describe('accessibility contract', () => {
	const layout = read('src/routes/+layout.svelte');

	it('the root layout starts with a skip link that targets #main', () => {
		expect(layout).toMatch(/<a class="skip-link" href="#main">/);
		expect(layout.indexOf('skip-link')).toBeLessThan(layout.indexOf('<Navigation'));
	});

	it('<main id="main"> is focusable so the skip link lands on it', () => {
		expect(layout).toMatch(/<main id="main" tabindex="-1">/);
	});

	it('the skip link is hidden until focused', () => {
		expect(layout).toMatch(/\.skip-link:focus\s*\{[^}]*transform: none/);
	});

	it('only the root layout renders a <main>, so there is exactly one landmark', () => {
		const offenders = walk(join(root, 'src/routes'))
			.filter((f) => !f.endsWith('src/routes/+layout.svelte'))
			.filter((f) => /^\s*<main[\s>]/m.test(readFileSync(f, 'utf8')))
			.map((f) => f.replace(root + '/', ''));
		expect(offenders).toEqual([]);
	});

	it('the document declares its language and a viewport', () => {
		const html = read('src/app.html');
		expect(html).toMatch(/<html[^>]*\blang="/);
		expect(html).toMatch(/name="viewport"/);
	});

	it('focuses the h1 after a client navigation', () => {
		document.body.innerHTML = '<main id="main"><h1>Hello</h1></main>';
		const el = focusAfterNavigation(document);
		expect(el?.tagName).toBe('H1');
		expect(document.activeElement).toBe(el);
		expect(el?.getAttribute('tabindex')).toBe('-1');
	});

	it('falls back to <main>, and to nothing without one', () => {
		document.body.innerHTML = '<main id="main"><p>x</p></main>';
		expect(focusAfterNavigation(document)?.id).toBe('main');
		document.body.innerHTML = '';
		expect(focusAfterNavigation(document)).toBeNull();
	});
});
