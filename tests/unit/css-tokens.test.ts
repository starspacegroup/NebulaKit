import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Every `var(--x)` with no fallback must name a token that exists. A typo'd or deleted token
 * silently computes to `unset` (an invisible border, a transparent background), and no other
 * test notices. Colour tokens must also exist in both themes.
 */
const root = join(__dirname, '../..');
const SRC = join(root, 'src');

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) walk(full, out);
		else if (/\.(svelte|css|html)$/.test(name)) out.push(full);
	}
	return out;
}

/** Declarations of `--name:` inside the top-level blocks matching `selector` of app.css. */
function blockTokens(css: string, selector: RegExp): Set<string> {
	const found = new Set<string>();
	const re = /(^|\n)([^\n{}]+)\{([^{}]*)\}/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(css))) {
		if (!selector.test(m[2].trim())) continue;
		for (const d of m[3].matchAll(/(--[\w-]+)\s*:/g)) found.add(d[1]);
	}
	return found;
}

const appCss = readFileSync(join(SRC, 'app.css'), 'utf8');
const files = walk(SRC);
const sources = files.map((f) => ({ f, text: readFileSync(f, 'utf8') }));

/** Tokens declared anywhere: the theme file, a component's own style block, an inline style. */
const declared = new Set<string>();
for (const { text } of sources) {
	for (const m of text.matchAll(/(--[\w-]+)\s*:/g)) declared.add(m[1]);
	// Set from script: style.setProperty('--x', …) or a `style:--x=` directive.
	for (const m of text.matchAll(/(?:setProperty\(\s*|style:)['"]?(--[\w-]+)/g)) declared.add(m[1]);
}

/** var(--x) uses with no fallback, with line numbers. */
function bareUses(text: string): { token: string; line: number }[] {
	const uses: { token: string; line: number }[] = [];
	for (const m of text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
		uses.push({ token: m[1], line: text.slice(0, m.index).split('\n').length });
	}
	return uses;
}

/**
 * A token used without a fallback that is set per-instance by the parent (a style prop, a
 * loop variable) and so has no static declaration. Give each a reason.
 */
const ALLOW: Record<string, string> = {};

describe('css tokens', () => {
	it('every var(--x) with no fallback is declared somewhere', () => {
		const bad: string[] = [];
		for (const { f, text } of sources) {
			for (const u of bareUses(text)) {
				if (!declared.has(u.token) && !(u.token in ALLOW)) {
					bad.push(`${relative(root, f)}:${u.line} ${u.token}`);
				}
			}
		}
		expect(bad).toEqual([]);
	});

	it('every allowlist entry is still needed and has a reason', () => {
		for (const [token, reason] of Object.entries(ALLOW)) {
			expect(reason.length, token).toBeGreaterThan(10);
			expect(declared.has(token), `${token} is declared now; drop it from ALLOW`).toBe(false);
		}
	});

	it('every colour token is defined in both themes', () => {
		const light = blockTokens(appCss, /^:root$/);
		const dark = blockTokens(appCss, /^\[data-theme=['"]dark['"]\]$/);
		expect(light.size).toBeGreaterThan(20);
		expect(dark.size).toBeGreaterThan(20);
		// Colours that are the same in both themes are declared once, in :root.
		const SAME_IN_BOTH: Record<string, string> = {
			'--color-on-solid': 'white text on a solid fill, in light and dark'
		};
		const themed = (t: string) => /^--(color|code)-/.test(t) && !(t in SAME_IN_BOTH);
		const missingDark = [...light].filter((t) => themed(t) && !dark.has(t));
		const missingLight = [...dark].filter((t) => !light.has(t));
		expect(missingDark, 'in the light theme only').toEqual([]);
		expect(missingLight, 'in the dark theme only').toEqual([]);
	});
});
