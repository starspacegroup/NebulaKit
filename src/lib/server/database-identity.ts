/**
 * Database identity check (docs/DATABASE_IDENTITY.md): refuse to serve when the
 * bound D1 belongs to another app. A previous version of this template shipped
 * real resource ids and six sibling products ended up on one D1, sharing users
 * and OAuth secrets. `wrangler.toml` placeholders stop that at deploy time; this
 * stops it at request time.
 *
 * Opt-in. Set `DATABASE_APP_ID` (any stable string, e.g. the site slug) and the
 * first request claims the database by writing it to `site_settings`
 * (`database_app_id`); every later request in a fresh isolate compares it.
 * - Unset: fail OPEN, with one loud log line per isolate. Existing installs do
 *   not change behaviour.
 * - Set and different: `mismatch`; the hook answers 503 and the log names both ids.
 * - A read or write error (D1 down, `site_settings` not migrated): fail open and
 *   do not cache, so the next request tries again. The check guards against a
 *   wrong binding, not against D1 being unavailable, which the app already
 *   handles.
 * A verified database is cached per isolate (WeakSet on the binding).
 */
import type { D1Database } from '@cloudflare/workers-types';

export const DATABASE_APP_ID_KEY = 'database_app_id';

export type IdentityResult =
	| { status: 'unconfigured' }
	| { status: 'verified' | 'claimed' }
	| { status: 'mismatch'; expected: string; found: string }
	| { status: 'unavailable' };

const verified = new WeakSet<object>();
let warnedUnconfigured = false;

export function resetDatabaseIdentityCache(): void {
	warnedUnconfigured = false;
}

/** The pure decision: given what the database holds, what do we do? */
export function decideIdentity(
	expected: string,
	stored: string | null
): 'claim' | 'verified' | 'mismatch' {
	if (stored === null || stored === '') return 'claim';
	return stored === expected ? 'verified' : 'mismatch';
}

export async function checkDatabaseIdentity(
	db: D1Database | null | undefined,
	appId: string | undefined
): Promise<IdentityResult> {
	const expected = appId?.trim();
	if (!expected) {
		if (!warnedUnconfigured) {
			warnedUnconfigured = true;
			console.error(
				'[database-identity] DATABASE_APP_ID is not set: the bound D1 is not checked. Set it so a wrongly bound database is refused.'
			);
		}
		return { status: 'unconfigured' };
	}
	if (!db) return { status: 'unavailable' };
	if (verified.has(db)) return { status: 'verified' };

	try {
		const row = await db
			.prepare('SELECT value FROM site_settings WHERE key = ?')
			.bind(DATABASE_APP_ID_KEY)
			.first<{ value: string }>();
		const decision = decideIdentity(expected, row?.value ?? null);
		if (decision === 'mismatch') {
			const found = row?.value ?? '';
			console.error(
				`[database-identity] REFUSING TO SERVE: expected app id '${expected}' but this database belongs to '${found}'.`
			);
			return { status: 'mismatch', expected, found };
		}
		if (decision === 'claim') {
			// INSERT OR IGNORE then re-read: two isolates racing cannot both win.
			await db
				.prepare(
					`INSERT OR IGNORE INTO site_settings (key, value, updated_at)
					 VALUES (?, ?, datetime('now'))`
				)
				.bind(DATABASE_APP_ID_KEY, expected)
				.run();
			const after = await db
				.prepare('SELECT value FROM site_settings WHERE key = ?')
				.bind(DATABASE_APP_ID_KEY)
				.first<{ value: string }>();
			if (after && after.value !== expected) {
				console.error(
					`[database-identity] REFUSING TO SERVE: expected app id '${expected}' but this database belongs to '${after.value}'.`
				);
				return { status: 'mismatch', expected, found: after.value };
			}
			verified.add(db);
			console.warn(`[database-identity] claimed this database for app id '${expected}'.`);
			return { status: 'claimed' };
		}
		verified.add(db);
		return { status: 'verified' };
	} catch (err) {
		console.error('[database-identity] could not check the database, serving anyway:', err);
		return { status: 'unavailable' };
	}
}

/** Paths that answer even on a mismatch, so a deploy check can still see why. */
export function isIdentityExempt(pathname: string): boolean {
	return pathname === '/api/health' || pathname.startsWith('/api/health/');
}

export function mismatchResponse(): Response {
	return new Response('This site is bound to the wrong database. Check DATABASE_APP_ID.', {
		status: 503,
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
	});
}
