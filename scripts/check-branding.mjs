#!/usr/bin/env node
/**
 * Scan built output for leftover template identity, and for two build faults
 * that ship a broken site: an empty prerender and a relative og:image.
 *
 *   bun run build:ci && bun run check:branding
 *
 * NebulaKit is the template and legitimately says "NebulaKit", so the check is a
 * no-op while `site.slug` in src/lib/site.config.ts is still `nebulakit`. After
 * `bun run customize` changes the slug, it runs for real. `CHECK_BRANDING=1`
 * forces it on (the tests do), `CHECK_BRANDING=0` forces it off.
 * See docs/INITIAL_CUSTOMIZATION.md.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSiteConfig } from './site-config-parse.mjs';

export const FORBIDDEN = /nebulakit|starspacegroup|cosmic-grade/gi;
const TEXTY = new Set([
	'.html',
	'.js',
	'.mjs',
	'.css',
	'.json',
	'.txt',
	'.xml',
	'.svg',
	'.webmanifest'
]);
export const TEMPLATE_SLUG = 'nebulakit';

/**
 * True when the check should run: the app has been renamed, or it is forced on.
 * @param {string | undefined} slug
 * @param {Record<string, string | undefined>} [env]
 */
export function shouldRun(slug, env = process.env) {
	if (env.CHECK_BRANDING === '1') return true;
	if (env.CHECK_BRANDING === '0') return false;
	return slug !== undefined && slug !== TEMPLATE_SLUG;
}

/**
 * @param {string} dir
 * @param {(path: string) => void} visit
 */
function walk(dir, visit) {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) walk(path, visit);
		else visit(path);
	}
}

/**
 * @param {string[]} roots build directories to scan
 * @returns {{ problems: string[] }}
 */
export function scan(roots) {
	/** @type {string[]} */
	const problems = [];
	let pages = 0;
	for (const root of roots) {
		walk(root, (path) => {
			const ext = extname(path).toLowerCase();
			if (ext === '.html') pages++;
			if (!TEXTY.has(ext)) return;
			const found = readFileSync(path, 'utf8').match(FORBIDDEN);
			if (found) {
				const kinds = [...new Set(found.map((f) => f.toLowerCase()))].join(', ');
				problems.push(`${path}: ${found.length} template reference(s) (${kinds})`);
			}
		});
	}
	// adapter strictness can swallow a prerender failure and leave no pages at all.
	if (!pages) problems.push('no HTML pages in the build output: prerender failed silently');
	for (const root of roots) {
		const home = join(root, 'index.html');
		if (!existsSync(home)) continue;
		const og = readFileSync(home, 'utf8').match(/property="og:image"\s+content="([^"]*)"/);
		if (!og || !/^https?:\/\//.test(og[1])) {
			problems.push(
				`${home}: og:image is ${og ? JSON.stringify(og[1]) : 'missing'}; it needs an absolute URL (check site.url)`
			);
		}
	}
	return { problems };
}

function main() {
	const slug = parseSiteConfig(readFileSync('src/lib/site.config.ts', 'utf8')).slug;
	if (!shouldRun(slug)) {
		console.log(
			`check-branding: skipped (site.slug is still "${TEMPLATE_SLUG}", the template itself).`
		);
		return;
	}
	const roots = ['build', '.svelte-kit/cloudflare'].filter((d) => existsSync(d));
	if (!roots.length) {
		console.error('check-branding: no build output found; run `bun run build:ci` first.');
		process.exit(2);
	}
	const { problems } = scan(roots);
	if (problems.length) {
		for (const p of problems) console.error(`  ${p}`);
		console.error(`\ncheck-branding: ${problems.length} problem(s). Not complete.`);
		process.exit(1);
	}
	console.log(`check-branding: clean (${roots.join(', ')}).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
