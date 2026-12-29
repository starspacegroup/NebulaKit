/**
 * Early-access waitlist (migration 0040). Every function takes a D1Database
 * first. Rows are snake_case and mapped to a camelCase domain type.
 */
import type { D1Database } from '@cloudflare/workers-types';

export interface EarlyAccessSignup {
	id: string;
	email: string;
	createdAt: string;
}

interface Row {
	id: string;
	email: string;
	created_at: string;
}

export interface SignupMeta {
	referer?: string | null;
	userAgent?: string | null;
}

/** Idempotent: a repeat address (any case) reports `created: false`. */
export async function addEmailSignup(
	db: D1Database,
	email: string,
	meta: SignupMeta = {}
): Promise<{ created: boolean }> {
	const result = await db
		.prepare(
			`INSERT INTO early_access_signups (id, email, referer, user_agent)
			 VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`
		)
		.bind(
			crypto.randomUUID(),
			email,
			meta.referer?.slice(0, 500) ?? null,
			meta.userAgent?.slice(0, 500) ?? null
		)
		.run();
	return { created: (result.meta?.changes ?? 0) > 0 };
}

/** Newest first; `id` breaks ties so paging is a total order. */
export async function listEarlyAccessSignups(
	db: D1Database,
	options: { limit?: number; offset?: number } = {}
): Promise<EarlyAccessSignup[]> {
	const { limit = 100, offset = 0 } = options;
	const result = await db
		.prepare(
			'SELECT id, email, created_at FROM early_access_signups ORDER BY created_at DESC, id LIMIT ? OFFSET ?'
		)
		.bind(limit, offset)
		.all<Row>();
	return (result.results ?? []).map((r) => ({
		id: r.id,
		email: r.email,
		createdAt: r.created_at
	}));
}

export async function countEarlyAccessSignups(db: D1Database): Promise<number> {
	const row = await db
		.prepare('SELECT COUNT(*) AS n FROM early_access_signups')
		.first<{ n: number }>();
	return row?.n ?? 0;
}
