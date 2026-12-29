#!/usr/bin/env bun
/**
 * spacing.mjs — the spacing guard.
 *
 * Every `padding`, `margin`, and `gap` in `src/` takes its length from the scale
 * in `src/app.css` (`--spacing-*`). A fixed `px` or `rem` length is a violation,
 * because it drifts: one page uses 0.75rem, the next 12px, the next 0.7rem, and
 * the gutters stop lining up. Relative units (`em`, `ch`, `%`, `vw`, `vh`, `lh`)
 * and `0`, `auto`, `1px` hairlines are deliberate and allowed.
 *
 *   bun run validate:spacing          report violations, exit 1 if any
 *   bun run validate:spacing --fix    snap each one to the nearest token
 *
 * A line that must keep a fixed length (a pixel-exact icon, a code sample that
 * shows CSS) carries `spacing-ok: <reason>` in a comment on that line or the line
 * above. The reason is required.
 *
 * `tests/unit/spacing-guard.test.ts` runs the same scan on every `bun run test`.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The scale. Keep in step with `src/app.css`; the guard test checks that it is. */
export const SCALE = [
	{ token: '--spacing-2xs', px: 2 },
	{ token: '--spacing-xs', px: 4 },
	{ token: '--spacing-sm', px: 8 },
	{ token: '--spacing-smd', px: 12 },
	{ token: '--spacing-md', px: 16 },
	{ token: '--spacing-mdl', px: 20 },
	{ token: '--spacing-lg', px: 24 },
	{ token: '--spacing-xl', px: 32 },
	{ token: '--spacing-2xl', px: 48 }
];

const PROP =
	/^(padding|margin|gap|row-gap|column-gap)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$/;
const FIXED = /(-?\d*\.?\d+)(px|rem)\b/g;
const OK_MARK = /spacing-ok:\s*\w/;

/** Nearest token for a length in px. Ties go up, so a half step never shrinks. */
/** @param {number} px */
export function nearest(px) {
	const abs = Math.abs(px);
	let best = SCALE[0];
	for (const step of SCALE) {
		if (Math.abs(step.px - abs) <= Math.abs(best.px - abs)) best = step;
	}
	return best.token;
}

/** @param {number} num @param {string} unit */
function toPx(num, unit) {
	return unit === 'rem' ? num * 16 : num;
}

/** Rewrite one value, or return null when nothing in it is a fixed length. */
/** @param {string} value @returns {string | null} */
export function snapValue(value) {
	let changed = false;
	const out = value.replace(
		FIXED,
		(/** @type {string} */ whole, /** @type {string} */ n, /** @type {string} */ unit) => {
			const px = toPx(parseFloat(n), unit);
			if (Math.abs(px) === 1 && unit === 'px') return whole; // hairline
			if (px === 0) return '0';
			changed = true;
			const token = `var(${nearest(px)})`;
			return px < 0 ? `calc(-1 * ${token})` : token;
		}
	);
	return changed ? out : null;
}

/** Strip what is already on the scale, so `var(--spacing-md)` never counts. */
/** @param {string} value */
function hasFixedLength(value) {
	const bare = value.replace(/var\(\s*--[\w-]+[^)]*\)/g, '');
	for (const m of bare.matchAll(FIXED)) {
		const px = toPx(parseFloat(m[1]), m[2]);
		if (px === 0) continue;
		if (Math.abs(px) === 1 && m[2] === 'px') continue;
		return true;
	}
	return false;
}

/** @param {string} text @param {string} [file] */
export function scanSource(text, file = '') {
	const lines = text.split('\n');
	/** @type {{ file: string, line: number, prop: string, value: string, fix: string | null }[]} */
	const found = [];
	const decl = /(^|[;{\s"'])([a-z-]+)\s*:\s*([^;{}"'`]+?)\s*(?=;|}|"|'|`|$)/g;
	lines.forEach((line, i) => {
		if (OK_MARK.test(line) || (i > 0 && OK_MARK.test(lines[i - 1]))) return;
		decl.lastIndex = 0;
		let m;
		while ((m = decl.exec(line))) {
			const [, , prop, value] = m;
			if (!PROP.test(prop) || !hasFixedLength(value)) continue;
			found.push({ file, line: i + 1, prop, value, fix: snapValue(value) });
		}
	});
	return found;
}

/** @param {string} root */
export function sourceFiles(root) {
	/** @type {string[]} */
	const out = [];
	(function walk(dir) {
		for (const name of readdirSync(dir)) {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) walk(path);
			else if (/\.(svelte|css)$/.test(name)) out.push(path);
		}
	})(join(root, 'src'));
	return out;
}

/** @param {string} root */
export function scanProject(root) {
	return sourceFiles(root).flatMap((f) => scanSource(readFileSync(f, 'utf8'), relative(root, f)));
}

/** @param {string} text */
export function fixSource(text) {
	const lines = text.split('\n');
	let count = 0;
	const fixed = lines.map((line, i) => {
		if (OK_MARK.test(line) || (i > 0 && OK_MARK.test(lines[i - 1]))) return line;
		return line.replace(
			/(^|[;{\s"'])([a-z-]+)(\s*:\s*)([^;{}"'`]+?)(\s*(?=;|}|"|'|`|$))/g,
			(whole, lead, prop, colon, value, tail) => {
				if (!PROP.test(prop)) return whole;
				const snapped = hasFixedLength(value) ? snapValue(value) : null;
				if (snapped === null) return whole;
				count++;
				return lead + prop + colon + snapped + tail;
			}
		);
	});
	return { text: fixed.join('\n'), count };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = fileURLToPath(new URL('..', import.meta.url));
	if (process.argv.includes('--fix')) {
		let total = 0;
		for (const f of sourceFiles(root)) {
			const { text, count } = fixSource(readFileSync(f, 'utf8'));
			if (count) {
				writeFileSync(f, text);
				total += count;
			}
		}
		console.log(`Snapped ${total} fixed lengths to the spacing scale.`);
	}
	const left = scanProject(root);
	if (left.length) {
		console.error(`${left.length} fixed spacing length(s) outside the scale:`);
		for (const v of left) console.error(`  ${v.file}:${v.line}  ${v.prop}: ${v.value}`);
		console.error(
			'Use a --spacing-* token (see src/app.css), or mark the line `spacing-ok: <reason>`.'
		);
		process.exit(1);
	}
	console.log('Spacing: every padding, margin, and gap is on the scale.');
}
