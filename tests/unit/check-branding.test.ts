import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { scan, shouldRun } from '../../scripts/check-branding.mjs';

const dirs: string[] = [];
function build(files: Record<string, string>): string {
	const root = mkdtempSync(join(process.env.TMPDIR ?? '.', 'branding-'));
	dirs.push(root);
	for (const [name, body] of Object.entries(files)) {
		mkdirSync(join(root, name, '..'), { recursive: true });
		writeFileSync(join(root, name), body);
	}
	return root;
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const home = (og: string) => `<meta property="og:image" content="${og}" />`;

describe('check-branding', () => {
	it('is a no-op on the template itself, and forceable either way', () => {
		expect(shouldRun('nebulakit', {})).toBe(false);
		expect(shouldRun('my-app', {})).toBe(true);
		expect(shouldRun('nebulakit', { CHECK_BRANDING: '1' })).toBe(true);
		expect(shouldRun('my-app', { CHECK_BRANDING: '0' })).toBe(false);
	});

	it('passes a clean build with an absolute og:image', () => {
		const root = build({ 'index.html': home('https://my.app/og.png') });
		expect(scan([root]).problems).toEqual([]);
	});

	it('reports a surviving template name with its file', () => {
		const root = build({
			'index.html': home('https://my.app/og.png'),
			'a/b.js': 'x = "Built with NebulaKit"'
		});
		const { problems } = scan([root]);
		expect(problems).toHaveLength(1);
		expect(problems[0]).toContain('b.js');
	});

	it('fails an empty prerender', () => {
		expect(scan([build({ 'app.js': 'ok' })]).problems.join()).toContain('prerender failed');
	});

	it('fails a relative or missing og:image', () => {
		expect(scan([build({ 'index.html': home('/og.png') })]).problems.join()).toContain('absolute');
		expect(scan([build({ 'index.html': '<html></html>' })]).problems.join()).toContain('missing');
	});
});
