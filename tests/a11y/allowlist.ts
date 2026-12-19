/**
 * The ONLY place an axe finding may be waived. One entry waives one rule on one
 * selector (optionally on one route). There is no other exemption: no blanket rule
 * disable, no `exclude()` in the test.
 *
 * Every entry needs a written reason, and tests/e2e/accessibility.test.ts has a
 * test per entry that fails when the finding is no longer there (a stale waiver).
 * Prefer fixing the page. See docs/ACCESSIBILITY.md.
 */
export interface A11yWaiver {
	/** axe rule id, e.g. `color-contrast`. */
	rule: string;
	/** A substring of the failing node's CSS selector. Required: no whole-rule waivers. */
	selector: string;
	/** The route where the finding appears. */
	route: string;
	/** Why it cannot be fixed, in a full sentence. */
	reason: string;
}

export const A11Y_WAIVERS: readonly A11yWaiver[] = [];
