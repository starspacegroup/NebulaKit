// @ts-nocheck: plain Node script, imported by tests only for its pure functions
/**
 * The pure parts of the staging scripts (deploy-staging.mjs, env-diff.mjs): reading the two wrangler
 * configs, checking that staging cannot reach production's data, and comparing KV key sets. Nothing
 * here touches the network, the filesystem or git, so it is unit-tested (tests/unit/staging.test.ts).
 *
 * Nothing is hardcoded: the project name, the resource ids and the binding names all come from
 * `wrangler.toml` (production) and `wrangler.staging.toml` (staging). See docs/STAGING.md.
 */

const PLACEHOLDER = /REPLACE_ME/;

/** `key = "value"` pairs of one block of TOML lines (comments and blank lines skipped). */
function pairs(lines) {
	const out = {};
	for (const raw of lines) {
		const line = raw.trim();
		if (!line || line.startsWith('#')) continue;
		const m = line.match(/^([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/);
		if (m) out[m[1]] = m[2];
	}
	return out;
}

/**
 * What the staging scripts need from a wrangler.toml: the Pages project `name`, the build output dir,
 * and the D1, KV and R2 bindings. A deliberately small reader, not a TOML parser: it understands
 * top-level `key = "string"` lines and `[[array.tables]]` of string pairs, which is all of it.
 */
export function parseWrangler(text) {
	const blocks = [{ table: '', lines: [] }];
	for (const raw of String(text).split('\n')) {
		const header = raw.trim().match(/^\[\[?([A-Za-z0-9_.]+)\]\]?$/);
		if (header) blocks.push({ table: header[1], lines: [] });
		else blocks[blocks.length - 1].lines.push(raw);
	}
	const top = pairs(blocks[0].lines);
	const of = (table) => blocks.filter((b) => b.table === table).map((b) => pairs(b.lines));
	return {
		name: top.name ?? null,
		outDir: top.pages_build_output_dir ?? null,
		d1: of('d1_databases'),
		kv: of('kv_namespaces'),
		r2: of('r2_buckets')
	};
}

const isPlaceholder = (value) => !value || PLACEHOLDER.test(value);

/** The binding named `name` (default the first), or undefined. */
function binding(list, name) {
	return (name && list.find((b) => b.binding === name)) || list[0];
}

/**
 * Can staging touch production's data? Returns `{ errors, warnings }`.
 *
 * Errors (a deploy or a migration must stop): staging has no project name, or the same one as
 * production (a deploy would overwrite the live site); a D1 or KV binding with a placeholder id; a D1
 * or KV id, or a database name, that production also uses. Warnings: the R2 bucket is shared, which
 * works (the deploy token often has no R2 scope) but puts test files in the live bucket.
 */
export function checkStaging(prod, stage) {
	const errors = [];
	const warnings = [];
	if (!stage.name) errors.push('wrangler.staging.toml has no `name` (the staging Pages project).');
	else if (stage.name === prod.name) {
		errors.push(
			`staging's project name "${stage.name}" is production's. Deploying would overwrite the live site; give staging its own project.`
		);
	}
	const prodDb = binding(prod.d1, 'DB');
	const stageDb = binding(stage.d1, 'DB');
	if (!stageDb) errors.push('wrangler.staging.toml has no [[d1_databases]] binding.');
	else {
		if (isPlaceholder(stageDb.database_id))
			errors.push('staging D1 database_id is a placeholder: create its own database.');
		else if (prodDb && stageDb.database_id === prodDb.database_id)
			errors.push(
				"staging D1 database_id is production's: staging would write to the live database."
			);
		if (prodDb && stageDb.database_name && stageDb.database_name === prodDb.database_name)
			errors.push(`staging D1 database_name "${stageDb.database_name}" is production's.`);
	}
	const prodKv = binding(prod.kv, 'KV');
	const stageKv = binding(stage.kv, 'KV');
	if (!stageKv) errors.push('wrangler.staging.toml has no [[kv_namespaces]] binding.');
	else {
		if (isPlaceholder(stageKv.id))
			errors.push('staging KV id is a placeholder: create its own namespace.');
		else if (prodKv && [prodKv.id, prodKv.preview_id].includes(stageKv.id))
			errors.push("staging KV id is production's: staging could flip the live site's settings.");
	}
	for (const bucket of stage.r2) {
		if (prod.r2.some((p) => p.bucket_name && p.bucket_name === bucket.bucket_name)) {
			warnings.push(
				`R2 bucket "${bucket.bucket_name}" is shared with production: test uploads land in the live bucket.`
			);
		}
	}
	return { errors, warnings };
}

/** The staging config as it must be written to the scratch directory: only the build dir changes. */
export function stagingConfigFor(text, absoluteOutDir) {
	const line = `pages_build_output_dir = ${JSON.stringify(absoluteOutDir)}`;
	return /^pages_build_output_dir\s*=.*$/m.test(text)
		? text.replace(/^pages_build_output_dir\s*=.*$/m, line)
		: `${line}\n${text}`;
}

/** A git branch name that is safe to hand to wrangler. */
export function safeBranch(value, fallback = 'staging') {
	const v = String(value ?? '').trim();
	return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,60}$/.test(v) && !v.includes('..') ? v : fallback;
}

/** The wrangler argv for a staging deploy (run from the scratch directory). */
export function deployArgs(stage, branch) {
	return [
		'wrangler',
		'pages',
		'deploy',
		'--project-name',
		stage.name,
		'--branch',
		safeBranch(branch),
		'--commit-dirty=true'
	];
}

/** Key names only in one namespace. `auth_config:*` is reported separately: its absence is often deliberate. */
export function compareKeys(prodKeys, stageKeys) {
	const missingFromStaging = [];
	const authMissing = [];
	for (const key of [...prodKeys].sort()) {
		if (stageKeys.has(key)) continue;
		(key.startsWith('auth_config:') ? authMissing : missingFromStaging).push(key);
	}
	const onlyOnStaging = [...stageKeys].filter((k) => !prodKeys.has(k)).sort();
	return { missingFromStaging, authMissing, onlyOnStaging };
}

/** Settings whose VALUES are safe to print and must be identical, plus any the operator adds. */
export function mustMatchKeys(extra = '') {
	const keys = new Set(['admin_first_login_completed']);
	for (const k of String(extra).split(','))
		if (/^[A-Za-z0-9_:.-]+$/.test(k.trim())) keys.add(k.trim());
	return [...keys];
}

/** `name N, name N` out of `d1 execute` JSON-ish output, for the counts that are expected to differ. */
export function parseCounts(output, names) {
	const found = [];
	for (const name of names) {
		const m = String(output).match(new RegExp(`"${name}":\\s*(\\d+)`));
		if (m) found.push(`${name} ${m[1]}`);
	}
	return found;
}
