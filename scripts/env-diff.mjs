#!/usr/bin/env node
/**
 * What is different between production and staging, and whether it should be. (docs/STAGING.md)
 *
 *   bun run env:diff
 *
 * THREE KINDS OF DIFFERENCE, AND ONLY ONE IS A BUG.
 *   MUST MATCH   code, schema, and settings that decide how the site behaves. A difference means
 *                staging is not testing the real site.
 *   MUST DIFFER  the database, the KV namespace, the session secret, payment and mail credentials.
 *                Identical would mean staging could take real money, mail customers or edit the real
 *                order book. (The config check below fails if the ids are shared.)
 *   MAY DIFFER   content and data volume. An empty staging shop is not a fault.
 *
 * VALUES ARE NEVER PRINTED for anything that could be a credential. Key NAMES are compared, and values
 * only for a short list of settings that are not secret (`admin_first_login_completed`, plus any you add
 * in ENV_DIFF_MATCH_KEYS, comma separated). `auth_config:*` holds OAuth client secrets: presence only.
 *
 * Everything comes from wrangler.toml and wrangler.staging.toml. Environment: CLOUDFLARE_ACCOUNT_ID
 * (wrangler's), PROD_BRANCH (default main), STAGING_BRANCH (default staging), ENV_DIFF_COUNT_TABLES
 * (comma separated tables to count, default users).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	checkStaging,
	compareKeys,
	mustMatchKeys,
	parseCounts,
	parseWrangler,
	safeBranch
} from './lib/staging.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readConfig = (file) => {
	try {
		return parseWrangler(readFileSync(path.join(root, file), 'utf8'));
	} catch {
		console.error(`env-diff: cannot read ${file} (docs/STAGING.md).`);
		process.exit(2);
	}
};
const prod = readConfig('wrangler.toml');
const stage = readConfig('wrangler.staging.toml');
const side = (cfg, args) => ({
	name: cfg === prod ? 'prod' : 'staging',
	kv: (cfg.kv.find((b) => b.binding === 'KV') ?? cfg.kv[0])?.id,
	db: (cfg.d1.find((b) => b.binding === 'DB') ?? cfg.d1[0])?.database_name,
	cfg: args
});
const PROD = side(prod, []);
const STAGE = side(stage, ['--config', 'wrangler.staging.toml']);

const wrangler = (args) => {
	try {
		return execFileSync('bunx', ['wrangler', ...args], {
			cwd: root,
			encoding: 'utf8',
			env: process.env,
			stdio: ['ignore', 'pipe', 'ignore']
		});
	} catch {
		return '';
	}
};
// `kv key list` is a LIST operation: 1,000 a day free against 100,000 reads. One per namespace per run,
// which is why this is a command somebody runs and not something on a timer.
const kvNames = (id) => {
	try {
		return new Set(
			JSON.parse(wrangler(['kv', 'key', 'list', '--namespace-id', id])).map((k) => k.name)
		);
	} catch {
		return null;
	}
};
const kvValue = (id, key) =>
	wrangler(['kv', 'key', 'get', '--namespace-id', id, key]).trim().split('\n').pop() ?? '';
const git = (args) => {
	try {
		return execFileSync('git', args, {
			cwd: root,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		}).trim();
	} catch {
		return null;
	}
};

let problems = 0;
const bad = (s) => {
	problems++;
	console.log('  ✘ ' + s);
};
const ok = (s) => console.log('  ✓ ' + s);
const note = (s) => console.log('  · ' + s);

console.log('\nCONFIG');
const { errors, warnings } = checkStaging(prod, stage);
errors.forEach(bad);
warnings.forEach(note);
if (!errors.length) ok('staging has its own project, database and KV namespace');

console.log('\nCODE');
const mainBranch = safeBranch(process.env.PROD_BRANCH, 'main');
const stageBranch = safeBranch(process.env.STAGING_BRANCH);
const diff = git(['diff', '--stat', mainBranch, stageBranch]);
if (diff === null)
	note(`could not compare ${mainBranch} with ${stageBranch} (is there a ${stageBranch} branch?)`);
else if (diff === '') ok(`${mainBranch} and ${stageBranch} hold the same tree`);
else bad(`${mainBranch} and ${stageBranch} differ:\n${diff}`);

console.log('\nSCHEMA');
for (const env of [PROD, STAGE]) {
	const out = wrangler(['d1', 'migrations', 'list', env.db, '--remote', ...env.cfg]);
	/No migrations to apply/.test(out)
		? ok(`${env.name} has every migration applied`)
		: bad(
				`${env.name} has migrations pending (bun run db:migrate${env === STAGE ? ':staging' : ''})`
			);
}

console.log('\nSETTINGS (KV)');
const p = kvNames(PROD.kv);
const s = kvNames(STAGE.kv);
if (!p || !s) bad('could not read one of the namespaces. Is wrangler logged in?');
else {
	const { missingFromStaging, authMissing, onlyOnStaging } = compareKeys(p, s);
	missingFromStaging.forEach((k) => bad(`${k} is missing from staging`));
	// An OAuth provider whose staging redirect URI is not registered would show a button that fails.
	authMissing.forEach((k) =>
		note(`${k} is missing from staging: register its staging callback first, then copy`)
	);
	onlyOnStaging.forEach((k) => note(`${k} exists only on staging`));
	for (const key of mustMatchKeys(process.env.ENV_DIFF_MATCH_KEYS)) {
		if (!p.has(key)) continue;
		kvValue(PROD.kv, key) === kvValue(STAGE.kv, key)
			? ok(`${key} matches`)
			: bad(`${key} differs. This decides behaviour and must match`);
	}
}

console.log('\nDATA (expected to differ: staging is an empty shop)');
const tables = (process.env.ENV_DIFF_COUNT_TABLES || 'users')
	.split(',')
	.map((t) => t.trim())
	.filter((t) => /^[A-Za-z0-9_]+$/.test(t));
for (const env of [PROD, STAGE]) {
	const sql = `SELECT ${tables.map((t) => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(', ')};`;
	const out = wrangler(['d1', 'execute', env.db, '--remote', ...env.cfg, '--command', sql]);
	note(`${env.name}: ${parseCounts(out, tables).join(', ') || 'unreadable'}`);
}

console.log(
	problems === 0
		? '\nIn step. Nothing that must match is different.\n'
		: `\n${problems} difference${problems === 1 ? '' : 's'} that should not be there.\n`
);
process.exit(problems === 0 ? 0 : 1);
