import { describe, it, expect } from 'vitest';
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const routes = join(__dirname, '../../src/routes');

function staticPages(dir: string, base = ''): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			if (/[[(]/.test(name) || ['api', 'admin', 'feeds'].includes(name)) continue;
			out.push(...staticPages(path, `${base}/${name}`));
		} else if (name === '+page.svelte') out.push(base || '/');
	}
	return out;
}

describe('rendered spacing check covers every public page', () => {
	it('lists each static route in tests/e2e/spacing.test.ts', () => {
		const spec = readFileSync(join(__dirname, '../e2e/spacing.test.ts'), 'utf8');
		const listed = [...spec.matchAll(/^\t'(\/[^']*)'/gm)].map((m) => m[1]);
		const missing = staticPages(routes).filter((r) => r !== '/setup' && !listed.includes(r));
		expect(missing).toEqual([]);
	});
});
