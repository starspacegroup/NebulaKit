/**
 * A content hash for every file in static/ (docs/CACHING.md). Those files keep their names, so
 * `?v=<hash>` is what tells a browser the file changed. svelte.config.js writes the map as a module
 * (aliased `$asset-versions`; a real file, because the service worker's build runs no plugins) and
 * a versioned app.html. vite.config.ts keeps the map fresh in dev and versions site.webmanifest.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MANIFEST = '/site.webmanifest';
const OUT = 'node_modules/.cache/asset-versions';
export const VERSIONS_MODULE = `${OUT}/versions.js`;

/** @param {string | Buffer} data */
export const hashOf = (data) => createHash('sha256').update(data).digest('hex').slice(0, 10);

/** @param {string} root @returns {string[]} URL paths ("/favicon.svg") of every static file */
export function staticFiles(root = 'static') {
	return readdirSync(root, { recursive: true, withFileTypes: true })
		.filter((e) => e.isFile() && !e.name.startsWith('.'))
		.map((e) => '/' + join(e.parentPath, e.name).slice(join(root).length + 1))
		.sort();
}

/**
 * The manifest with `?v=` on each icon it lists.
 * @param {string} text @param {Record<string, string>} versions
 */
export function versionManifest(text, versions) {
	const manifest = JSON.parse(text);
	for (const icon of manifest.icons ?? []) {
		if (!icon.src.startsWith('/')) continue;
		const path = icon.src.split('?')[0];
		if (!versions[path]) throw new Error(`${MANIFEST}: no static file ${path}`);
		icon.src = `${path}?v=${versions[path]}`;
	}
	return JSON.stringify(manifest, null, '\t') + '\n';
}

/** @param {string} root @returns {Record<string, string>} */
export function assetVersions(root = 'static') {
	/** @type {Record<string, string>} */
	const versions = {};
	const files = staticFiles(root);
	for (const path of files) versions[path] = hashOf(readFileSync(join(root, path)));
	// Hashed as served: a new icon changes the manifest's URL too.
	if (files.includes(MANIFEST)) {
		versions[MANIFEST] = hashOf(
			versionManifest(readFileSync(join(root, MANIFEST), 'utf8'), versions)
		);
	}
	return versions;
}

/**
 * Puts `?v=` on every `%sveltekit.assets%/file` in app.html. Throws on a file that is not there.
 * @param {string} html @param {Record<string, string>} versions
 */
export function versionTemplate(html, versions) {
	return html.replace(/(%sveltekit\.assets%)(\/[^"'?#\s)]+)/g, (_, prefix, path) => {
		if (!versions[path]) throw new Error(`app.html: no static file ${path}`);
		return `${prefix}${path}?v=${versions[path]}`;
	});
}

/** Leaves an unchanged file alone: several processes of one build write the same thing. */
function write(/** @type {string} */ file, /** @type {string} */ text) {
	mkdirSync(OUT, { recursive: true });
	if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
}

export function writeVersionsModule(root = 'static') {
	write(VERSIONS_MODULE, `export default ${JSON.stringify(assetVersions(root))};\n`);
	write(
		`${OUT}/versions.d.ts`,
		'declare const versions: Readonly<Record<string, string>>;\nexport default versions;\n'
	);
}

/** Writes the versioned copy of app.html and returns its path, for `kit.files.appTemplate`. */
export function versionedAppTemplate(source = 'src/app.html') {
	const out = `${OUT}/app.html`;
	write(out, versionTemplate(readFileSync(source, 'utf8'), assetVersions()));
	return out;
}

/** @returns {import('vite').Plugin} */
export function assetVersionsPlugin(root = 'static') {
	return {
		name: 'asset-versions',
		// A literal asset('/typo.png') stops the build, not just the page that renders it.
		transform(code, id) {
			if (!/\/(src|packages)\/(?!.*\.(test|spec)\.)/.test(id) || id.includes('node_modules'))
				return;
			for (const [, path] of code.matchAll(/(?<![\w.])asset\(\s*['"](\/[^'"$]*)['"]/g)) {
				if (!existsSync(join(root, path))) this.error(`asset('${path}'): no file in ${root}/`);
			}
		},
		configureServer(server) {
			const refresh = (/** @type {string} */ file) => {
				if (!file.includes(`/${root}/`)) return;
				writeVersionsModule(root);
				server.moduleGraph.onFileChange(resolve(VERSIONS_MODULE));
				server.ws.send({ type: 'full-reload' });
			};
			server.watcher.on('add', refresh).on('change', refresh).on('unlink', refresh);
		},
		// Vite has copied static/ by now and the adapter has not: version the built manifest.
		writeBundle(options) {
			const file = join(options.dir ?? '', MANIFEST);
			if (!options.dir || !existsSync(file)) return;
			writeFileSync(file, versionManifest(readFileSync(file, 'utf8'), assetVersions(root)));
		}
	};
}
