/**
 * static/ files keep their names, so every address of one carries `?v=<content hash>`
 * (docs/CACHING.md). This fails when source names such a file without the helper.
 */
import { asset, assetIfStatic, withVersion } from '$lib/asset';
import fc from 'fast-check';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	assetVersions,
	hashOf,
	staticFiles,
	versionManifest,
	versionTemplate
} from '../../scripts/lib/asset-versions.mjs';

/** Where a bare path is right. `file path` -> why. */
const ALLOW: Record<string, string> = {
	'src/lib/site.config.ts /og-image.png':
		'config is plain data read by node scripts; resolveShareImage adds ?v=',
	'src/lib/seo/share-image.ts /og-image.png':
		'FALLBACK_SHARE_IMAGE is data; resolveShareImage adds ?v=',
	'src/lib/utils/offline.ts /offline.html': 'the name; the service worker asks asset() for it',
	'src/lib/server/site-mode.ts /favicon.svg': 'allowlist of pathnames, which have no query',
	'src/lib/server/site-mode.ts /favicon-light.svg': 'allowlist of pathnames',
	'src/lib/server/site-mode.ts /favicon-dark.svg': 'allowlist of pathnames',
	'src/lib/server/site-mode.ts /site.webmanifest': 'allowlist of pathnames'
};

const files = staticFiles();

function sources(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
		const path = join(dir, e.name);
		if (e.name === 'node_modules' || e.name === 'generated') return [];
		if (e.isDirectory()) return sources(path);
		return /\.(svelte|ts|js|css|html|md|svx)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)
			? [path]
			: [];
	});
}

/** Comments may name a file freely. */
const code = (text: string) =>
	text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every bare mention of a static file (or of a folder of them, as a built-up path). */
function bare(text: string): string[] {
	const folders = new Set(
		files.filter((f) => f.lastIndexOf('/') > 0).map((f) => f.slice(0, f.lastIndexOf('/') + 1))
	);
	const found: string[] = [];
	for (const path of [...files, ...folders]) {
		// In a quote, backtick, url(), markdown link or attribute; not a longer path or another host.
		const tail = path.endsWith('/') ? '' : '(?![\\w.-])';
		const re = new RegExp(
			`(asset(?:IfStatic)?\\(\\s*)?(?:["'\`(=]|%sveltekit\\.assets%|\\{base\\}|\\{assets\\})${escape(path)}${tail}`,
			'g'
		);
		for (const match of code(text).matchAll(re)) if (!match[1]) found.push(path);
	}
	return found;
}

describe('static files are always named with their version', () => {
	it('finds a bare reference', () => {
		expect(bare(`<img src="/favicon.svg" />`)).toEqual(['/favicon.svg']);
		expect(bare(`<img src={asset('/favicon.svg')} />`)).toEqual([]);
	});

	it('has no bare reference in src/ or packages/', () => {
		const wrong = [...sources('src'), ...sources('packages')]
			// app.html is rewritten at build time (checked below).
			.filter((f) => f !== join('src', 'app.html'))
			.flatMap((f) => bare(readFileSync(f, 'utf8')).map((path) => `${f} ${path}`))
			.filter((key) => !ALLOW[key]);
		expect(wrong, 'use asset() from $lib/asset (docs/CACHING.md)').toEqual([]);
	});

	it('has no stale allowlist entry', () => {
		const stale = Object.keys(ALLOW).filter((key) => {
			const [file, path] = key.split(' ');
			return !bare(readFileSync(file, 'utf8')).includes(path);
		});
		expect(stale).toEqual([]);
	});

	it('names only files that exist in every literal asset() call', () => {
		for (const file of [...sources('src'), ...sources('packages')]) {
			for (const [, path] of code(readFileSync(file, 'utf8')).matchAll(
				/(?<![\w.])asset\(\s*'(\/[^'$]*)'/g
			)) {
				expect(files, `${file}: ${path}`).toContain(path);
			}
		}
	});

	it('versions every static file app.html and the web manifest name', () => {
		const versions = assetVersions();
		const html = versionTemplate(readFileSync('src/app.html', 'utf8'), versions);
		const refs = html.match(/%sveltekit\.assets%[^"]*/g) ?? [];
		expect(refs.length).toBeGreaterThan(0);
		for (const ref of refs) expect(ref).toMatch(/\?v=[0-9a-f]{10}$/);
		const manifest = JSON.parse(
			versionManifest(readFileSync('static/site.webmanifest', 'utf8'), versions)
		);
		for (const icon of manifest.icons ?? []) expect(icon.src).toMatch(/\?v=[0-9a-f]{10}$/);
	});

	it('fails on a file that is not there', () => {
		expect(() => asset('/nope.png')).toThrow('/nope.png');
		expect(() => versionTemplate('<link href="%sveltekit.assets%/nope.png">', {})).toThrow();
		expect(() => versionManifest('{"icons":[{"src":"/nope.png"}]}', {})).toThrow();
	});
});

describe('the address helper', () => {
	const name = fc.stringMatching(/^\/[a-z0-9-]{1,12}\.(png|svg|html)$/);
	const map = fc.dictionary(name, fc.stringMatching(/^[0-9a-f]{10}$/), { minKeys: 1 });

	it('is the path and the hash of that file', () => {
		fc.assert(
			fc.property(map, (versions) =>
				Object.entries(versions).every(
					([path, v]) => withVersion(path, versions) === `${path}?v=${v}`
				)
			)
		);
	});

	it('throws for any path the map does not hold, prototype names included', () => {
		fc.assert(
			fc.property(map, fc.string(), (versions, path) => {
				fc.pre(!Object.hasOwn(versions, path));
				expect(() => withVersion(path, versions)).toThrow();
			})
		);
		expect(() => withVersion('constructor', {})).toThrow();
	});

	it('leaves other addresses alone, and does not version twice', () => {
		fc.assert(
			fc.property(
				fc.oneof(fc.string(), fc.webUrl(), fc.constantFrom(...files)),
				(url) => assetIfStatic(assetIfStatic(url)) === assetIfStatic(url)
			)
		);
		expect(assetIfStatic('/media/uploads/a.png')).toBe('/media/uploads/a.png');
	});

	it('changes a file’s address exactly when its bytes change', () => {
		const dir = mkdtempSync(join(tmpdir(), 'assets-'));
		try {
			mkdirSync(join(dir, 'sub'));
			writeFileSync(join(dir, 'sub', 'a.txt'), 'one');
			writeFileSync(join(dir, 'b.txt'), 'two');
			const before = assetVersions(dir);
			writeFileSync(join(dir, 'b.txt'), 'three');
			const after = assetVersions(dir);
			expect(after['/sub/a.txt']).toBe(before['/sub/a.txt']);
			expect(after['/b.txt']).not.toBe(before['/b.txt']);
			fc.assert(
				fc.property(fc.string(), fc.string(), (a, b) => (hashOf(a) === hashOf(b)) === (a === b))
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
