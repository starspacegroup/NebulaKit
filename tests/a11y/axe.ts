import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { A11Y_WAIVERS } from './allowlist';

/** WCAG 2.2 Level AA, plus axe's best-practice rules. */
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

export interface Finding {
	rule: string;
	impact: string | null | undefined;
	help: string;
	nodes: string[];
}

export async function runAxe(
	page: Page,
	opts: { route?: string; useWaivers?: boolean; include?: string } = {}
) {
	// Colours are read at the instant of the scan, so let an opening fade or slide finish first.
	// A loop that never ends (a spinner) is left running.
	await page.evaluate(() =>
		Promise.all(
			document
				.getAnimations()
				.filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
				.map((a) => a.finished.catch(() => undefined))
		)
	);
	let builder = new AxeBuilder({ page }).withTags(AXE_TAGS);
	// `include` scopes the scan to the component under test and its popup. It does not switch a rule off.
	if (opts.include) builder = builder.include(opts.include);
	const results = await builder.analyze();
	const useWaivers = opts.useWaivers ?? true;
	const findings: Finding[] = [];
	for (const v of results.violations) {
		const nodes = v.nodes
			.map((n) => ({ sel: n.target.join(' '), summary: n.failureSummary ?? '', html: n.html }))
			.filter(
				(n) =>
					!useWaivers ||
					!A11Y_WAIVERS.some(
						(w) =>
							w.rule === v.id &&
							n.sel.includes(w.selector) &&
							(!opts.route || w.route === opts.route)
					)
			)
			.map(
				(n) =>
					`${n.sel}\n    ${n.html.slice(0, 160)}\n    ${n.summary.split('\n').slice(0, 3).join(' | ')}`
			);
		if (nodes.length) findings.push({ rule: v.id, impact: v.impact, help: v.help, nodes });
	}
	return findings;
}

export function format(findings: Finding[]): string {
	return findings
		.map((f) => `[${f.impact}] ${f.rule}: ${f.help}\n  - ${f.nodes.join('\n  - ')}`)
		.join('\n');
}
