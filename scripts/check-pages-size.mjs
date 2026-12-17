#!/usr/bin/env node
/**
 * Cloudflare Pages rejects a deploy when any single file is over 25 MiB, and it
 * says so only at upload time. Run this after the build to find the file first:
 *
 *   bun run build && bun run check:pages-size
 *
 * Usually the culprit is a .wasm file (an ONNX or ffmpeg runtime) or a video
 * under static/. Fetch it from a CDN or put it in R2 instead. Pass directories
 * to scan others; the default is .svelte-kit/cloudflare.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMIT_BYTES = 25 * 1024 * 1024;

/**
 * @param {string} root
 * @param {number} [limit]
 * @returns {{ path: string, bytes: number }[]} files strictly over the limit
 */
export function findOversize(root, limit = LIMIT_BYTES) {
	/** @type {{ path: string, bytes: number }[]} */
	const found = [];
	/** @param {string} dir */
	const walk = (dir) => {
		for (const name of readdirSync(dir)) {
			const path = join(dir, name);
			const st = statSync(path);
			if (st.isDirectory()) walk(path);
			else if (st.size > limit) found.push({ path, bytes: st.size });
		}
	};
	walk(root);
	return found;
}

function main() {
	const args = process.argv.slice(2);
	const roots = (args.length ? args : ['.svelte-kit/cloudflare']).filter((d) => existsSync(d));
	if (!roots.length) {
		console.error('check-pages-size: no build output found; run `bun run build` first.');
		process.exit(2);
	}
	const bad = roots.flatMap((r) => findOversize(r));
	if (bad.length) {
		for (const { path, bytes } of bad) {
			console.error(`  ${path}: ${(bytes / 1024 / 1024).toFixed(1)} MiB`);
		}
		console.error(
			`\ncheck-pages-size: ${bad.length} file(s) over 25 MiB; Cloudflare Pages will refuse the deploy.`
		);
		process.exit(1);
	}
	console.log(`check-pages-size: every file is within 25 MiB (${roots.join(', ')}).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
