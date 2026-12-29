import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * AGENTS.md: use theme tokens, never hardcode a colour. A literal like #ef4444 does not follow
 * the dark theme, escapes contrast validation, and drifts from the palette. This scans every
 * .svelte and .css file under src/ for hex, rgb()/hsl()/oklch() and named colours, outside
 * the token definition file (src/app.css), where they belong.
 *
 * Pure black used only for its alpha (shadows, scrims, mask gradients) is exempt: it is the same
 * in both themes by design. A fallback inside var(--x, #abc) is NOT exempt: it hides a missing
 * token. Anything else that must stay literal goes in ALLOW below with a reason.
 */
const root = join(__dirname, '../..');

/** Files that define colour tokens: literals belong here. */
const TOKEN_FILES = new Set(['src/app.css']);

/** file -> reason it may carry literal colours. Keep this list short. */
const ALLOW: Record<string, string> = {
	'src/lib/components/BuiltWithNebulaKit.svelte':
		'the NebulaKit logo mark: brand artwork with fixed colours, not UI chrome',
	'src/routes/+page.svelte':
		'home hero: third-party brand logos (Svelte, Cloudflare) and decorative SVG gradients that are the same in both themes'
};

const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/;
const FUNC = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*([^)]*)\)/;
const NAMED =
	/\b(?:color|background(?:-color)?|border(?:-[a-z]+)*|fill|stroke|outline(?:-color)?|stop-color)\s*:\s*(?:white|black|red|blue|green|gray|grey|orange|yellow|purple|pink|silver|navy|teal|maroon|olive|lime|aqua|fuchsia)\b/;
const COLOUR_CONTEXT = /color|fill|stroke|background|border|shadow|gradient|outline|var\(/i;

/** Pure black for alpha only: rgb(0 0 0 / .5), rgba(0, 0, 0, .2). */
const BLACK = /^0[\s,]+0[\s,]+0\s*(?:[,/]|$)/;

export function scanLine(line: string): string | null {
	const code = line.replace(/&#\d+;/g, '');
	if (HEX.test(code) && COLOUR_CONTEXT.test(code)) return 'hex colour';
	const f = FUNC.exec(code);
	if (f && !BLACK.test(f[1].trim())) return `${code.match(/\b\w+\(/)?.[0] ?? 'colour fn'} colour`;
	if (NAMED.test(code)) return 'named colour';
	return null;
}

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) walk(full, out);
		else if (/\.(svelte|css)$/.test(name)) out.push(full);
	}
	return out;
}

describe('colour guard', () => {
	it('no hardcoded colour outside the token files', () => {
		const bad: string[] = [];
		for (const f of walk(join(root, 'src'))) {
			const rel = relative(root, f);
			if (TOKEN_FILES.has(rel) || rel in ALLOW) continue;
			readFileSync(f, 'utf8')
				.split('\n')
				.forEach((line, i) => {
					const why = scanLine(line);
					if (why) bad.push(`${rel}:${i + 1} ${why}: ${line.trim().slice(0, 80)}`);
				});
		}
		expect(bad).toEqual([]);
	});

	it('every allowlisted file exists and still needs its entry', () => {
		for (const [file, reason] of Object.entries(ALLOW)) {
			expect(reason.length, file).toBeGreaterThan(15);
			const text = readFileSync(join(root, file), 'utf8');
			expect(
				text.split('\n').some((l) => scanLine(l)),
				`${file} has no literal colours left; drop it from ALLOW`
			).toBe(true);
		}
	});

	it('the scanner recognises what it should', () => {
		expect(scanLine('color: #fff;')).toBe('hex colour');
		expect(scanLine('background: rgba(1, 2, 3, 0.5);')).toMatch(/colour/);
		expect(scanLine('color: hsl(10 20% 30%);')).toMatch(/colour/);
		expect(scanLine('color: white;')).toBe('named colour');
		expect(scanLine('color: var(--color-danger, #dc2626);')).toBe('hex colour');
		expect(scanLine('background: rgb(0 0 0 / 0.5);')).toBeNull();
		expect(scanLine('box-shadow: 0 1px rgba(0, 0, 0, 0.05);')).toBeNull();
		expect(scanLine('color: var(--color-text);')).toBeNull();
		expect(scanLine('title="Move up">&#8593;</button')).toBeNull();
		expect(scanLine('orderNumber="#10482"')).toBeNull();
	});
});
