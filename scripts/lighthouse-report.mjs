#!/usr/bin/env node
// @ts-nocheck: plain Node script, imported by tests only for its pure functions
// Run Lighthouse on the live site's public pages and send the scores to /admin/lighthouse.
//
// Why: the page can ask Google's PageSpeed Insights API, whose keyless quota is shared by the whole
// internet and is often used up (HTTP 429). This runs Lighthouse itself, so there is no Google quota
// or key. The site only needs CRON_SECRET (the same bearer the /api/cron routes use).
//
//   CRON_SECRET=... bun run lighthouse:report https://your.site [mobile|desktop]
//
// Needs Chrome (set CHROME_PATH if it is not on PATH). The GitHub Action in
// .github/workflows/lighthouse.yml runs this daily. It asks the site for the page list, so the list
// never drifts from the sitemap, and it loads each public page once.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Only what the admin page shows is sent: the scores and the title/score of each audit. */
export function reduceReport(lhr) {
	const categories = {};
	for (const [key, value] of Object.entries(lhr?.categories ?? {})) {
		categories[key] = {
			score: value.score,
			auditRefs: (value.auditRefs ?? []).map((r) => ({ id: r.id }))
		};
	}
	const audits = {};
	for (const [id, a] of Object.entries(lhr?.audits ?? {})) {
		audits[id] = {
			score: a.score,
			title: a.title,
			description: a.description,
			displayValue: a.displayValue
		};
	}
	return { lighthouseVersion: lhr?.lighthouseVersion, categories, audits };
}

/** `[origin] [mobile|desktop]` from argv and env. Throws on a missing origin. */
export function parseArgs(argv, env = {}) {
	const origin = (argv[0] || env.SITE_ORIGIN || '').replace(/\/$/, '');
	if (!/^https?:\/\//.test(origin)) {
		throw new Error(
			'Give the site origin: lighthouse-report.mjs https://your.site [mobile|desktop]'
		);
	}
	return { origin, strategy: argv[1] === 'desktop' ? 'desktop' : 'mobile' };
}

/** The lighthouse CLI arguments for one page. */
export function lighthouseArgs(url, strategy) {
	return [
		'--yes',
		'lighthouse@12',
		url,
		'--output=json',
		'--output-path=stdout',
		'--quiet',
		'--only-categories=performance,accessibility,best-practices,seo',
		'--chrome-flags=--headless=new --no-sandbox',
		...(strategy === 'desktop' ? ['--preset=desktop'] : [])
	];
}

async function main() {
	let args;
	try {
		args = parseArgs(process.argv.slice(2), process.env);
	} catch (err) {
		console.error(err.message);
		process.exit(2);
	}
	const { origin, strategy } = args;
	const secret = process.env.CRON_SECRET;
	if (!secret) {
		console.error('CRON_SECRET is not set');
		process.exit(2);
	}
	const headers = { authorization: `Bearer ${secret}`, 'content-type': 'application/json' };
	const endpoint = `${origin}/api/lighthouse/report`;

	const listing = await fetch(endpoint, { headers });
	if (!listing.ok) {
		console.error(`Could not get the page list: HTTP ${listing.status}`);
		process.exit(1);
	}
	const { paths } = await listing.json();

	let failed = 0;
	for (const path of paths) {
		const run = spawnSync('npx', lighthouseArgs(`${origin}${path}`, strategy), {
			encoding: 'utf8',
			maxBuffer: 64 * 1024 * 1024
		});
		if (run.status !== 0 || !run.stdout) {
			console.error(
				`${path}: Lighthouse failed (${run.status}) ${String(run.stderr).slice(0, 200)}`
			);
			failed += 1;
			continue;
		}
		const response = await fetch(endpoint, {
			method: 'POST',
			headers,
			body: JSON.stringify({ path, strategy, report: reduceReport(JSON.parse(run.stdout)) })
		});
		const text = await response.text();
		if (!response.ok) failed += 1;
		console.log(`${path}: ${response.status} ${text.slice(0, 120)}`);
	}
	process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
