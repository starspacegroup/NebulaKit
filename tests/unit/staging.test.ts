import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
	checkStaging,
	compareKeys,
	deployArgs,
	mustMatchKeys,
	parseCounts,
	parseWrangler,
	safeBranch,
	stagingConfigFor
} from '../../scripts/lib/staging.mjs';

const PROD = `
name = "shop"
pages_build_output_dir = ".svelte-kit/cloudflare"
# database_id = "commented"
[[d1_databases]]
binding = "DB"
database_name = "shop-db"
database_id = "11111111-1111-1111-1111-111111111111"
[[kv_namespaces]]
binding = "KV"
id = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
preview_id = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
[[r2_buckets]]
binding = "BUCKET"
bucket_name = "shop-files"
[vars]
X = "1"
`;
const STAGE = `
name = "shop-staging"
pages_build_output_dir = ".svelte-kit/cloudflare"
[[d1_databases]]
binding = "DB"
database_name = "shop-staging-db"
database_id = "22222222-2222-2222-2222-222222222222"
[[kv_namespaces]]
binding = "KV"
id = "cccccccccccccccccccccccccccccccc"
preview_id = "dddddddddddddddddddddddddddddddd"
[[r2_buckets]]
binding = "BUCKET"
bucket_name = "shop-staging-files"
`;

describe('parseWrangler', () => {
	it('reads the project, build dir and bindings, and skips comments and other tables', () => {
		const cfg = parseWrangler(PROD);
		expect(cfg.name).toBe('shop');
		expect(cfg.outDir).toBe('.svelte-kit/cloudflare');
		expect(cfg.d1).toEqual([
			{
				binding: 'DB',
				database_name: 'shop-db',
				database_id: '11111111-1111-1111-1111-111111111111'
			}
		]);
		expect(cfg.kv[0]).toMatchObject({ binding: 'KV', id: 'a'.repeat(32) });
		expect((cfg.r2[0] as Record<string, string>).bucket_name).toBe('shop-files');
	});
	it('copes with an empty file', () => {
		expect(parseWrangler('')).toEqual({ name: null, outDir: null, d1: [], kv: [], r2: [] });
	});
});

describe('checkStaging', () => {
	const prod = parseWrangler(PROD);
	it('accepts a staging config with its own project, database and KV', () => {
		expect(checkStaging(prod, parseWrangler(STAGE))).toEqual({ errors: [], warnings: [] });
	});
	it("refuses production's project name, ids and database name", () => {
		const same = checkStaging(prod, parseWrangler(PROD));
		expect(same.errors.join('\n')).toMatch(/project name/);
		expect(same.errors.join('\n')).toMatch(/D1 database_id is production/);
		expect(same.errors.join('\n')).toMatch(/database_name/);
		expect(same.errors.join('\n')).toMatch(/KV id is production/);
	});
	it("refuses a KV id that is production's preview id", () => {
		const stage = parseWrangler(STAGE.replace('c'.repeat(32), 'b'.repeat(32)));
		expect(checkStaging(prod, stage).errors.join()).toMatch(/KV id is production/);
	});
	it('refuses placeholders and missing bindings', () => {
		const stage = parseWrangler(
			'name = "x"\n[[d1_databases]]\nbinding="DB"\ndatabase_id = "REPLACE_ME"\n[[kv_namespaces]]\nbinding="KV"\nid="REPLACE_ME"\n'
		);
		expect(checkStaging(prod, stage).errors).toHaveLength(2);
		const bare = checkStaging(prod, parseWrangler(''));
		expect(bare.errors).toHaveLength(3);
	});
	it('warns, but does not refuse, a shared R2 bucket', () => {
		const stage = parseWrangler(STAGE.replace('shop-staging-files', 'shop-files'));
		const r = checkStaging(prod, stage);
		expect(r.errors).toEqual([]);
		expect(r.warnings[0]).toMatch(/shared with production/);
	});
	it('property: a staging config that copies any production id is always refused', () => {
		fc.assert(
			fc.property(fc.constantFrom('database_id', 'kv'), (which) => {
				const text =
					which === 'database_id'
						? STAGE.replace(
								'22222222-2222-2222-2222-222222222222',
								'11111111-1111-1111-1111-111111111111'
							)
						: STAGE.replace('c'.repeat(32), 'a'.repeat(32));
				return checkStaging(prod, parseWrangler(text)).errors.length > 0;
			})
		);
	});
});

describe('deploy helpers', () => {
	it('rewrites only the build dir, adding it when absent', () => {
		expect(stagingConfigFor(STAGE, '/abs/out')).toContain('pages_build_output_dir = "/abs/out"');
		expect(stagingConfigFor(STAGE, '/abs/out')).toContain('name = "shop-staging"');
		expect(stagingConfigFor('name = "x"', '/o').startsWith('pages_build_output_dir = "/o"')).toBe(
			true
		);
	});
	it('builds the wrangler arguments from the staging project, with a safe branch', () => {
		expect(deployArgs({ name: 'shop-staging' }, 'dev-stage')).toEqual([
			'wrangler',
			'pages',
			'deploy',
			'--project-name',
			'shop-staging',
			'--branch',
			'dev-stage',
			'--commit-dirty=true'
		]);
		expect(deployArgs({ name: 'p' }, '--evil')).toContain('staging');
	});
	it('property: safeBranch never returns anything wrangler could read as a flag', () => {
		fc.assert(
			fc.property(fc.string(), (value) => {
				const b = safeBranch(value);
				return /^[A-Za-z0-9]/.test(b) && !b.includes('..') && b.length <= 61;
			})
		);
		expect(safeBranch(undefined)).toBe('staging');
		expect(safeBranch('a..b', 'x')).toBe('x');
	});
});

describe('env-diff helpers', () => {
	it('compares key names and reports auth_config absences separately', () => {
		const r = compareKeys(
			new Set(['a', 'b', 'auth_config:github', 'only-prod']),
			new Set(['a', 'extra', 'b'])
		);
		expect(r).toEqual({
			missingFromStaging: ['only-prod'],
			authMissing: ['auth_config:github'],
			onlyOnStaging: ['extra']
		});
	});
	it('always checks admin_first_login_completed and adds only well-formed extra keys', () => {
		expect(mustMatchKeys('')).toEqual(['admin_first_login_completed']);
		expect(mustMatchKeys('reset_route_disabled, bad key;rm, x:y')).toEqual([
			'admin_first_login_completed',
			'reset_route_disabled',
			'x:y'
		]);
	});
	it('reads counts out of wrangler output', () => {
		expect(parseCounts('"users": 4,\n"orders": 9', ['users', 'orders', 'nope'])).toEqual([
			'users 4',
			'orders 9'
		]);
		expect(parseCounts('', ['users'])).toEqual([]);
	});
});

describe('scripts/deploy-staging.mjs --dry-run (in a scratch copy, nothing deployed)', () => {
	const base = join(process.cwd(), '.llm-outputs');
	mkdirSync(base, { recursive: true });
	const dir = mkdtempSync(join(base, 'staging-test-'));
	afterAll(() => rmSync(dir, { recursive: true, force: true }));

	function run(stage: string | null) {
		cpSync(join(process.cwd(), 'scripts'), join(dir, 'scripts'), { recursive: true });
		writeFileSync(join(dir, 'wrangler.toml'), PROD);
		if (stage !== null) writeFileSync(join(dir, 'wrangler.staging.toml'), stage);
		return spawnSync('node', [join(dir, 'scripts', 'deploy-staging.mjs'), '--dry-run'], {
			cwd: dir,
			encoding: 'utf8',
			env: { ...process.env, STAGING_BRANCH: 'dev-stage' }
		});
	}

	it('plans the deploy from the configs alone', () => {
		const r = run(STAGE);
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('project shop-staging, branch dev-stage');
		expect(r.stdout).toContain('--project-name shop-staging');
	});
	it("refuses a staging config that shares production's database", () => {
		const r = run(
			STAGE.replace('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111')
		);
		expect(r.status).toBe(1);
		expect(r.stderr).toMatch(/not safe to deploy/);
	});
	it('says what to do when wrangler.staging.toml is missing', () => {
		rmSync(join(dir, 'wrangler.staging.toml'), { force: true });
		const r = run(null);
		expect(r.status).toBe(1);
		expect(r.stderr).toMatch(/wrangler\.staging\.example\.toml/);
	});
});
