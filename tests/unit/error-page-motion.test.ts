import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('src/routes/+error.svelte', 'utf8');

describe('error page motion', () => {
	it('stops every looping animation under prefers-reduced-motion', () => {
		const block = source.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\t\}/);
		expect(block).not.toBeNull();
		const rule = block![1];
		const animated = [...source.matchAll(/\n\t\.([\w-]+) \{[^}]*animation:/g)].map((m) => m[1]);
		expect(animated.length).toBeGreaterThan(0);
		for (const cls of new Set(animated)) {
			expect(rule).toContain(`.${cls}`);
		}
		expect(rule).toContain('animation: none');
	});
});
