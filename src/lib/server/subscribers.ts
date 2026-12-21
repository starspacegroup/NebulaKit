/**
 * Email signups: an address and little else, from the NewsletterSignup form
 * (migration 0061). /admin/subscribers lists them (masked); /unsubscribe/<token>
 * lets a person leave. Opt-in: see `subscribersEnabled`.
 */
import type { D1Database } from '@cloudflare/workers-types';
import { readSiteSetting, writeSiteSetting } from './site-settings';

export const SUBSCRIBERS_ENABLED_KEY = 'subscribers_enabled';

export async function subscribersEnabled(db: D1Database | undefined): Promise<boolean> {
	return (await readSiteSetting(db, SUBSCRIBERS_ENABLED_KEY)) === '1';
}

export async function setSubscribersEnabled(db: D1Database, on: boolean): Promise<void> {
	await writeSiteSetting(db, SUBSCRIBERS_ENABLED_KEY, on ? '1' : '0');
}

export interface Subscriber {
	id: string;
	email: string;
	name: string | null;
	source: string | null;
	createdAt: string;
	unsubscribedAt: string | null;
}

type Row = {
	id: string;
	email: string;
	name: string | null;
	source: string | null;
	created_at: string;
	unsubscribed_at: string | null;
	token?: string;
};

const toSubscriber = (r: Row): Subscriber => ({
	id: r.id,
	email: r.email,
	name: r.name,
	source: r.source,
	createdAt: r.created_at,
	unsubscribedAt: r.unsubscribed_at
});

// The same permissive check the contact form uses: one @, a dot after it.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const EMAIL_MAX = 254;
export const NAME_MAX = 100;
export const SOURCE_MAX = 200;

export type SignupInput = { email: string; name: string | null; source: string | null };

/** Trim and check what the form sent. */
export function validateSignup(raw: {
	email?: unknown;
	name?: unknown;
	source?: unknown;
}): { ok: true; value: SignupInput } | { ok: false; error: string } {
	const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
	if (!email) return { ok: false, error: 'Please give an email address.' };
	if (email.length > EMAIL_MAX || !EMAIL.test(email))
		return { ok: false, error: 'That email address does not look right.' };
	const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, NAME_MAX) : '';
	const source = typeof raw.source === 'string' ? raw.source.trim() : '';
	return {
		ok: true,
		value: {
			email,
			name: name || null,
			// Only a site path is kept, never a whole URL someone typed in.
			source:
				source.startsWith('/') && !source.startsWith('//') ? source.slice(0, SOURCE_MAX) : null
		}
	};
}

/** 32 URL-safe characters from 24 random bytes. */
export function newToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(24));
	return btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
}
export const TOKEN = /^[A-Za-z0-9_-]{32}$/;

export function unsubscribeUrl(origin: string, token: string): string {
	return `${origin.replace(/\/$/, '')}/unsubscribe/${token}`;
}

/**
 * Add an address, or bring back one that left. Signing up twice is not an
 * error: the first row (and its date) stays, and a name given now fills one
 * left empty before. Says whether the address is new to the list.
 */
export async function subscribe(db: D1Database, input: SignupInput): Promise<{ added: boolean }> {
	const id = crypto.randomUUID();
	const r = await db
		.prepare(
			`INSERT INTO subscribers (id, email, name, source, token) VALUES (?, ?, ?, ?, ?)
			 ON CONFLICT (email) DO UPDATE SET
			   name = COALESCE(subscribers.name, excluded.name),
			   unsubscribed_at = NULL
			 RETURNING id`
		)
		.bind(id, input.email, input.name, input.source, newToken())
		.first<{ id: string }>();
	// On a conflict the row that comes back is the old one, with its own id.
	return { added: r?.id === id };
}

/** The signup behind an unsubscribe link, or null. */
export async function byToken(db: D1Database, t: string): Promise<Subscriber | null> {
	if (!TOKEN.test(t)) return null;
	const r = await db
		.prepare(
			'SELECT id, email, name, source, created_at, unsubscribed_at FROM subscribers WHERE token = ?'
		)
		.bind(t)
		.first<Row>();
	return r ? toSubscriber(r) : null;
}

/** Take an address off the list. False when the link names nobody. */
export async function unsubscribe(db: D1Database, t: string): Promise<boolean> {
	if (!TOKEN.test(t)) return false;
	const r = await db
		.prepare(
			`UPDATE subscribers
			 SET unsubscribed_at = COALESCE(unsubscribed_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
			 WHERE token = ?`
		)
		.bind(t)
		.run();
	return (r.meta?.changes ?? 0) > 0;
}

/** Newest first; `id` breaks ties so paging is a total order. */
export async function listSubscribers(
	db: D1Database,
	options: { limit?: number; offset?: number; withToken?: boolean } = {}
): Promise<(Subscriber & { token?: string })[]> {
	const { limit = 100, offset = 0, withToken = false } = options;
	const r = await db
		.prepare(
			`SELECT id, email, name, source, created_at, unsubscribed_at${withToken ? ', token' : ''}
			 -- cost-guard: ok admin list, one page of at most 200 rows from a small table
			 FROM subscribers ORDER BY created_at DESC, id LIMIT ? OFFSET ?`
		)
		.bind(limit, offset)
		.all<Row>();
	return (r.results ?? []).map((row) => ({
		...toSubscriber(row),
		...(withToken ? { token: row.token } : {})
	}));
}

export async function countSubscribers(db: D1Database): Promise<{ total: number; active: number }> {
	const r = await db
		.prepare(
			'SELECT COUNT(*) AS total, COALESCE(SUM(unsubscribed_at IS NULL), 0) AS active FROM subscribers'
		)
		.first<{ total: number; active: number }>();
	return { total: Number(r?.total ?? 0), active: Number(r?.active ?? 0) };
}
