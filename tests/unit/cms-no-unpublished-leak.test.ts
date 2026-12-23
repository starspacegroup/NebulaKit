/**
 * Guard: nothing public may list a CMS item before its publish date.
 *
 * A scheduled item is stored as `published` with a future `published_at`
 * (see src/lib/cms/schedule.ts), so `status = 'published'` on its own leaks it
 * into the sitemap, a feed or a menu. Every such query over content_items must
 * also use `liveSql(...)`. This scan fails when a new one does not.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');

// Queries that must see future items, with the number of them in each file.
const EXEMPT: Record<string, number> = {
	'lib/cms/go-live.ts': 1, // finds the next scheduled item
	'lib/server/stats-summary.ts': 1 // admin counts
};

function sources(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return sources(path);
		return /\.(ts|svelte)$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
	});
}

function unguarded(text: string): number {
	if (!text.includes('content_items')) return 0;
	const lines = text.split('\n');
	return lines.filter(
		(line, i) =>
			/status\s*=\s*'published'/.test(line) &&
			!/^\s*(\*|\/\/)/.test(line) &&
			!/^\s*(if|return|const)\b/.test(line) &&
			!lines.slice(i, i + 4).some((near) => near.includes('liveSql('))
	).length;
}

describe('unpublished content never reaches a public query', () => {
	it('spots a query that forgets the publish date', () => {
		expect(unguarded("FROM content_items\nWHERE status = 'published'")).toBe(1);
		expect(unguarded("FROM content_items\nWHERE status = 'published'\n${liveSql('d')}")).toBe(0);
	});

	it('every published-content query checks the publish date', () => {
		const found: Record<string, number> = {};
		for (const path of sources(SRC)) {
			const count = unguarded(readFileSync(path, 'utf-8'));
			if (count) found[relative(SRC, path)] = count;
		}
		expect(found).toEqual(EXEMPT);
	});
});
