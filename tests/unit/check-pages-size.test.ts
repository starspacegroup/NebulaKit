import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { LIMIT_BYTES, findOversize } from '../../scripts/check-pages-size.mjs';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function build(sizes: Record<string, number>): string {
	const root = mkdtempSync(join(process.env.TMPDIR ?? '.', 'pages-size-'));
	dirs.push(root);
	for (const [name, size] of Object.entries(sizes)) {
		mkdirSync(join(root, name, '..'), { recursive: true });
		writeFileSync(join(root, name), '');
		truncateSync(join(root, name), size); // sparse: no real disk use
	}
	return root;
}

describe('check-pages-size', () => {
	it('allows a file of exactly 25 MiB and reports one byte more', () => {
		expect(LIMIT_BYTES).toBe(26_214_400);
		const root = build({ 'ok.bin': LIMIT_BYTES, 'deep/big.wasm': LIMIT_BYTES + 1, 'small.js': 10 });
		const found = findOversize(root);
		expect(found).toHaveLength(1);
		expect(found[0].path).toContain('big.wasm');
		expect(found[0].bytes).toBe(LIMIT_BYTES + 1);
	});

	it('reports nothing for a small build', () => {
		expect(findOversize(build({ 'a.js': 1, 'b/c.css': 2 }))).toEqual([]);
	});
});
