import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SVELTE_IGNORES } from '../a11y/svelte-ignores';

/**
 * The static layer of the accessibility gate (docs/ACCESSIBILITY.md). The Svelte compiler
 * warns about a11y mistakes it can see in markup; `bun run check` fails on any warning
 * (svelte-check --fail-on-warnings). A warning may be silenced with `svelte-ignore` only
 * where tests/a11y/svelte-ignores.ts lists the file, the count and the reason.
 */
function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) walk(full, out);
		else if (full.endsWith('.svelte')) out.push(full);
	}
	return out;
}

const root = process.cwd();
const found: Record<string, number> = {};
for (const file of walk(join(root, 'src'))) {
	const n = (readFileSync(file, 'utf8').match(/svelte-ignore\s/g) ?? []).length;
	if (n) found[file.slice(root.length + 1)] = n;
}

describe('svelte-ignore allowlist', () => {
	it('every svelte-ignore is listed with a reason', () => {
		const unlisted = Object.keys(found).filter((f) => !(f in SVELTE_IGNORES));
		expect(unlisted, 'add a reason in tests/a11y/svelte-ignores.ts, or fix the warning').toEqual(
			[]
		);
	});

	it('counts match, so a new ignore in a listed file is noticed', () => {
		const wrong = Object.entries(SVELTE_IGNORES)
			.filter(([f, e]) => (found[f] ?? 0) !== e.count)
			.map(([f, e]) => `${f}: listed ${e.count}, found ${found[f] ?? 0}`);
		expect(wrong).toEqual([]);
	});

	it('every reason is a real sentence', () => {
		for (const [f, e] of Object.entries(SVELTE_IGNORES)) {
			expect(e.reason.length, f).toBeGreaterThan(40);
		}
	});
});

describe('the build fails on a Svelte warning', () => {
	it('"check" passes --fail-on-warnings to svelte-check', () => {
		const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
			scripts: Record<string, string>;
		};
		expect(pkg.scripts.check).toContain('--fail-on-warnings');
		expect(pkg.scripts['check:watch']).toBeDefined();
	});
});
