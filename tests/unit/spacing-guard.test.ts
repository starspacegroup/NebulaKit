import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	SCALE,
	scanSource,
	scanProject,
	snapValue,
	fixSource,
	nearest
} from '../../scripts/spacing.mjs';

const root = join(__dirname, '../..');

describe('spacing guard', () => {
	it('every padding, margin and gap in src/ is on the scale', () => {
		const bad = scanProject(root);
		expect(
			bad.map(
				(v: { file: string; line: number; prop: string; value: string }) =>
					`${v.file}:${v.line} ${v.prop}: ${v.value}`
			)
		).toEqual([]);
	});

	it('the scale in the guard matches the tokens in app.css', () => {
		const css = readFileSync(join(root, 'src/app.css'), 'utf8');
		for (const { token, px } of SCALE as { token: string; px: number }[]) {
			const m = css.match(new RegExp(`${token}:\\s*([\\d.]+)rem`));
			expect(m, token).not.toBeNull();
			expect(parseFloat(m![1]) * 16, token).toBe(px);
		}
	});

	it('flags fixed lengths and accepts tokens, relative units and hairlines', () => {
		const run = (s: string) => scanSource(s).length;
		expect(run('a { padding: 0.75rem; }')).toBe(1);
		expect(run('a { gap: 6px; }')).toBe(1);
		expect(run('a { margin: 0 auto var(--spacing-md); }')).toBe(0);
		expect(run('a { padding-left: 1.5em; margin: 0 1px; gap: 2ch; }')).toBe(0);
		expect(run('a { padding: 0; }')).toBe(0);
		expect(run('<div style="gap: 12px">')).toBe(1);
		expect(run('a { top: 4rem; width: 20rem; }')).toBe(0);
	});

	it('honours spacing-ok with a reason, on the line or the line above', () => {
		expect(scanSource('a { padding: 3px; } /* spacing-ok: icon grid */')).toEqual([]);
		expect(scanSource('/* spacing-ok: pixel-exact */\na { padding: 3px; }')).toEqual([]);
		expect(scanSource('a { padding: 3px; } /* spacing-ok: */')).toHaveLength(1);
	});

	it('snaps to the nearest token, ties up, negatives keep their sign', () => {
		expect(nearest(6)).toBe('--spacing-sm');
		expect(nearest(10)).toBe('--spacing-smd');
		expect(nearest(100)).toBe('--spacing-2xl');
		expect(snapValue('0.5rem 1rem')).toBe('var(--spacing-sm) var(--spacing-md)');
		expect(snapValue('-0.5rem')).toBe('calc(-1 * var(--spacing-sm))');
		expect(snapValue('var(--spacing-md)')).toBeNull();
		expect(fixSource('a { gap: 0.75rem; }\n').text).toBe('a { gap: var(--spacing-smd); }\n');
		expect(fixSource('a { gap: 0.75rem; } /* spacing-ok: x */').count).toBe(0);
	});
});
