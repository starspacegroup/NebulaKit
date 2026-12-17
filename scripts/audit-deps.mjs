#!/usr/bin/env node
/**
 * Dependency audit report. Runs `bun audit` and prints the findings. It is a
 * report, not a gate: it exits 0 unless NEBULAKIT_AUDIT_STRICT=true, so a new
 * advisory in a transitive package never blocks an unrelated change.
 */
import { spawnSync } from 'node:child_process';

const result = spawnSync('bun', ['audit'], { stdio: 'inherit' });
const code = result.status ?? 1;

if (code !== 0 && process.env.NEBULAKIT_AUDIT_STRICT !== 'true') {
	console.warn(
		'Dependency audit reported findings. Set NEBULAKIT_AUDIT_STRICT=true to fail on findings.'
	);
	process.exit(0);
}
process.exit(code);
