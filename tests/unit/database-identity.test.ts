import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import type { D1Database } from '@cloudflare/workers-types';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import {
	checkDatabaseIdentity,
	decideIdentity,
	isIdentityExempt,
	mismatchResponse,
	resetDatabaseIdentityCache
} from '../../src/lib/server/database-identity';
import { databaseIdentityHandler } from '../../src/hooks.server';

let db: D1Database;
beforeEach(() => {
	db = createSqliteD1();
	resetDatabaseIdentityCache();
	vi.restoreAllMocks();
});

describe('decideIdentity (properties)', () => {
	it('matches exactly, claims only when empty, otherwise refuses', () => {
		fc.assert(
			fc.property(
				fc.string({ minLength: 1 }),
				fc.option(fc.string(), { nil: null }),
				(exp, stored) => {
					const d = decideIdentity(exp, stored);
					if (stored === null || stored === '') expect(d).toBe('claim');
					else expect(d).toBe(stored === exp ? 'verified' : 'mismatch');
				}
			)
		);
	});
});

describe('checkDatabaseIdentity', () => {
	it('fails open and logs loudly once when unconfigured', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await checkDatabaseIdentity(db, undefined)).toEqual({ status: 'unconfigured' });
		expect(await checkDatabaseIdentity(db, '  ')).toEqual({ status: 'unconfigured' });
		expect(err).toHaveBeenCalledTimes(1);
	});

	it('claims an unclaimed database, then verifies it, caching per binding', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await checkDatabaseIdentity(db, 'app-a')).toEqual({ status: 'claimed' });
		expect(await checkDatabaseIdentity(db, 'app-a')).toEqual({ status: 'verified' });
		const spy = vi.spyOn(db, 'prepare');
		await checkDatabaseIdentity(db, 'app-a');
		expect(spy).not.toHaveBeenCalled();
	});

	it('refuses a database that belongs to another app', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await db
			.prepare("INSERT INTO site_settings (key, value) VALUES ('database_app_id', 'other')")
			.run();
		expect(await checkDatabaseIdentity(db, 'app-a')).toEqual({
			status: 'mismatch',
			expected: 'app-a',
			found: 'other'
		});
		// a mismatch is never cached as verified
		expect(await checkDatabaseIdentity(db, 'app-a')).toMatchObject({ status: 'mismatch' });
		expect((await mismatchResponse().text()).length).toBeGreaterThan(0);
		expect(mismatchResponse().status).toBe(503);
	});

	it('loses a claim race to the other app', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const real = db.prepare.bind(db);
		let reads = 0;
		vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
			if (sql.startsWith('SELECT') && reads++ === 0) {
				return { bind: () => ({ first: async () => null }) } as never;
			}
			if (sql.startsWith('INSERT')) {
				return { bind: () => ({ run: async () => {} }) } as never;
			}
			return real(sql);
		});
		await real("INSERT INTO site_settings (key, value) VALUES ('database_app_id', 'winner')").run();
		expect(await checkDatabaseIdentity(db, 'loser')).toMatchObject({
			status: 'mismatch',
			found: 'winner'
		});
	});

	it('fails open without caching when the database errors or is missing', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = {
			prepare: () => {
				throw new Error('no such table: site_settings');
			}
		} as unknown as D1Database;
		expect(await checkDatabaseIdentity(broken, 'x')).toEqual({ status: 'unavailable' });
		expect(await checkDatabaseIdentity(undefined, 'x')).toEqual({ status: 'unavailable' });
	});

	it('exempts only the health route', () => {
		expect(isIdentityExempt('/api/health')).toBe(true);
		expect(isIdentityExempt('/api/health/db')).toBe(true);
		expect(isIdentityExempt('/api/healthy')).toBe(false);
		expect(isIdentityExempt('/')).toBe(false);
	});
});

describe('databaseIdentityHandler', () => {
	const run = async (env: object, path = '/') => {
		const resolve = vi.fn(async () => new Response('ok'));
		const res = await databaseIdentityHandler({
			event: { platform: { env }, url: new URL(`http://x${path}`) },
			resolve
		} as never);
		return { res, resolve };
	};

	it('passes everything through when unset', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { res, resolve } = await run({ DB: db });
		expect(res.status).toBe(200);
		expect(resolve).toHaveBeenCalled();
	});

	it('answers 503 on a mismatch except for health', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await db
			.prepare("INSERT INTO site_settings (key, value) VALUES ('database_app_id', 'other')")
			.run();
		const bad = await run({ DB: db, DATABASE_APP_ID: 'mine' });
		expect(bad.res.status).toBe(503);
		expect(bad.resolve).not.toHaveBeenCalled();
		expect((await run({ DB: db, DATABASE_APP_ID: 'mine' }, '/api/health')).res.status).toBe(200);
	});

	it('serves when the id matches', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect((await run({ DB: db, DATABASE_APP_ID: 'mine' })).res.status).toBe(200);
	});
});
