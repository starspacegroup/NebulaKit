#!/usr/bin/env node
/**
 * Deploy the staging site without letting the live config near it. (docs/STAGING.md)
 *
 * `wrangler pages deploy` refuses `--config` ("Pages does not support custom paths for the Wrangler
 * configuration file") and reads `wrangler.toml` from the working directory. That file is the LIVE one:
 * its D1, its KV, its project name. Deploying staging from here would hand the staging project the
 * production database, the one thing staging exists to avoid.
 *
 * So the staging config is copied to a scratch directory (under `.llm-outputs/`, never /tmp) and
 * wrangler runs from there, with the build output referenced by absolute path. The real wrangler.toml
 * is never moved, edited or read by wrangler.
 *
 * Everything comes from the two configs: the project name and resource ids from `wrangler.toml` and
 * `wrangler.staging.toml`, the account from `CLOUDFLARE_ACCOUNT_ID` (wrangler's own variable), the git
 * branch from `STAGING_BRANCH` (default `staging`).
 *
 *   bun run deploy:staging            build, check, deploy
 *   node scripts/deploy-staging.mjs --dry-run   check and print the plan, deploy nothing
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	checkStaging,
	deployArgs,
	parseWrangler,
	safeBranch,
	stagingConfigFor
} from './lib/staging.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry-run');

function read(file, hint) {
	try {
		return readFileSync(path.join(root, file), 'utf8');
	} catch {
		console.error(`deploy-staging: cannot read ${file}. ${hint}`);
		process.exit(1);
	}
}

const prodText = read('wrangler.toml', '');
const stageText = read(
	'wrangler.staging.toml',
	"Copy wrangler.staging.example.toml to wrangler.staging.toml and fill in staging's own ids (docs/STAGING.md)."
);
const prod = parseWrangler(prodText);
const stage = parseWrangler(stageText);

const { errors, warnings } = checkStaging(prod, stage);
for (const w of warnings) console.warn(`  ! ${w}`);
if (errors.length) {
	console.error('\n  ✗ Staging is not safe to deploy:\n');
	for (const e of errors) console.error(`    - ${e}`);
	console.error('\n  See docs/STAGING.md.\n');
	process.exit(1);
}

// The same guard the production scripts run, pointed at the staging file.
const guard = spawnSync(
	'node',
	[path.join(root, 'scripts', 'check-bindings.mjs'), 'wrangler.staging.toml'],
	{
		cwd: root,
		stdio: 'inherit'
	}
);
if (guard.status !== 0) process.exit(guard.status ?? 1);

const out = path.resolve(root, stage.outDir ?? prod.outDir ?? '.svelte-kit/cloudflare');
const branch = safeBranch(process.env.STAGING_BRANCH);
const args = deployArgs(stage, branch);
console.log(
	`deploy-staging: project ${stage.name}, branch ${branch}, build ${path.relative(root, out)}`
);
if (DRY) {
	console.log(`deploy-staging: dry run. Would run: bunx ${args.join(' ')}`);
	process.exit(0);
}
if (!existsSync(out)) {
	console.error(
		`deploy-staging: ${out} does not exist. Run "bun run build" first (deploy:staging does).`
	);
	process.exit(1);
}

mkdirSync(path.join(root, '.llm-outputs'), { recursive: true });
const dir = mkdtempSync(path.join(root, '.llm-outputs', 'staging-'));
try {
	writeFileSync(path.join(dir, 'wrangler.toml'), stagingConfigFor(stageText, out));
	execFileSync('bunx', args, { cwd: dir, stdio: 'inherit', env: process.env });
} finally {
	rmSync(dir, { recursive: true, force: true });
}
