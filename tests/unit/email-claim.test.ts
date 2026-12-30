import { webcrypto } from 'node:crypto';
import type { D1Database } from '@cloudflare/workers-types';
import fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emailJoin, markEmailConfirmed } from '../../src/lib/server/email-claim';
import { reconcileOAuthAccount } from '../../src/lib/server/oauth-account';
import { mergeAccounts } from '../../src/lib/services/account-merge';
import { discordEmailPolicy } from '../../src/lib/utils/discord-identity';
import { confirmedGitHubEmail } from '../../src/lib/utils/github-identity';
import { createSqliteD1 } from '../helpers/sqlite-d1';

const VICTIM = 'victim@example.com';

beforeEach(() => {
	vi.stubGlobal('crypto', webcrypto as Crypto);
});

async function run(db: D1Database, sql: string, ...values: unknown[]) {
	await db
		.prepare(sql)
		.bind(...values)
		.run();
}

const account = (db: D1Database, id: string) =>
	db
		.prepare('SELECT email, password_hash, email_verified_at, github_login FROM users WHERE id = ?')
		.bind(id)
		.first<Record<string, string | null>>();

async function waysIn(db: D1Database, id: string) {
	const count = async (table: string) =>
		(await db
			.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`)
			.bind(id)
			.first<{ n: number }>())!.n;
	return {
		password: (await account(db, id))!.password_hash !== null,
		providers: await count('oauth_accounts'),
		aliases: await count('user_login_aliases'),
		sessions: await count('sessions')
	};
}

/** Somebody signs up with an address and adds every other way in that they can. */
async function planted(email = VICTIM, confirmed = false) {
	const db = createSqliteD1();
	await run(
		db,
		'INSERT INTO users (id, email, password_hash, github_login, email_verified_at) VALUES (?, ?, ?, ?, ?)',
		'first',
		email,
		'hash',
		'attacker',
		confirmed ? '2026-01-01' : null
	);
	await run(
		db,
		"INSERT INTO oauth_accounts (id, user_id, provider, provider_account_id) VALUES ('o', 'first', 'discord', '999')"
	);
	await run(
		db,
		"INSERT INTO user_login_aliases (id, user_id, email) VALUES ('a', 'first', 'other@example.com')"
	);
	await run(
		db,
		"INSERT INTO sessions (id, user_id, expires_at) VALUES ('s', 'first', '2099-01-01')"
	);
	return db;
}

function signIn(db: D1Database, email: string | null, providerAccountId = '1') {
	return reconcileOAuthAccount({
		db,
		provider: 'github',
		providerAccountId,
		legacyUserId: providerAccountId,
		email,
		createUser: (id) =>
			run(db, 'INSERT INTO users (id, email) VALUES (?, ?)', id, email ?? `${id}@github.local`),
		updateUser: async () => {}
	});
}

describe('a confirmed email that matches an unconfirmed account', () => {
	it('removes every earlier way in, then joins', async () => {
		const db = await planted();
		await expect(signIn(db, VICTIM)).resolves.toEqual({ userId: 'first' });
		expect(await waysIn(db, 'first')).toEqual({
			password: false,
			providers: 1,
			aliases: 0,
			sessions: 0
		});
		const row = (await account(db, 'first'))!;
		expect(row.github_login).toBeNull();
		expect(row.email_verified_at).not.toBeNull();
		const link = await db
			.prepare('SELECT provider FROM oauth_accounts')
			.first<{ provider: string }>();
		expect(link!.provider).toBe('github');
	});

	it('leaves a confirmed account as it was', async () => {
		const db = await planted(VICTIM, true);
		await signIn(db, VICTIM);
		expect(await waysIn(db, 'first')).toEqual({
			password: true,
			providers: 2,
			aliases: 1,
			sessions: 1
		});
	});

	it('does nothing without a confirmed email', async () => {
		const db = await planted();
		await expect(signIn(db, null)).resolves.toEqual({ userId: '1' });
		expect((await waysIn(db, 'first')).password).toBe(true);
	});

	it('never joins through an extra login email, even on a confirmed account', async () => {
		const db = await planted('attacker@example.com', true);
		await expect(signIn(db, 'other@example.com')).resolves.toEqual({ userId: '1' });
		expect(await waysIn(db, 'first')).toEqual({
			password: true,
			providers: 1,
			aliases: 0,
			sessions: 1
		});
		expect((await account(db, '1'))!.email).toBe('other@example.com');
	});

	it('does not touch the account on the next sign-in', async () => {
		const db = await planted();
		await signIn(db, VICTIM);
		await run(db, "UPDATE users SET password_hash = 'mine' WHERE id = 'first'");
		await signIn(db, VICTIM);
		expect((await account(db, 'first'))!.password_hash).toBe('mine');
	});

	it('joins only the own address, and keeps what was there only if confirmed', () => {
		fc.assert(
			fc.property(fc.boolean(), fc.boolean(), (primary, confirmed) => {
				const result = emailJoin(primary, confirmed);
				expect(result !== 'refuse').toBe(primary);
				expect(result === 'join').toBe(primary && confirmed);
			})
		);
	});
});

describe('which addresses count as confirmed', () => {
	it('marks only the address the account holds', async () => {
		const db = await planted();
		await markEmailConfirmed(db, 'first', 'someone@else.com');
		expect((await account(db, 'first'))!.email_verified_at).toBeNull();
		await markEmailConfirmed(db, 'first', ' Victim@Example.com ');
		expect((await account(db, 'first'))!.email_verified_at).not.toBeNull();
	});

	it('takes a GitHub address only when the list says it is verified', () => {
		fc.assert(
			fc.property(
				fc.array(fc.record({ email: fc.constantFrom(VICTIM, 'b@c.de'), verified: fc.boolean() })),
				(emails) => {
					expect(confirmedGitHubEmail(VICTIM, emails) === VICTIM).toBe(
						emails.some((e) => e.email === VICTIM && e.verified)
					);
				}
			)
		);
		for (const junk of [null, undefined, {}, 'x', [null], [{ verified: true }]]) {
			expect(confirmedGitHubEmail(VICTIM, junk)).toBeNull();
		}
	});

	it('never stores an unconfirmed Discord address', () => {
		fc.assert(
			fc.property(fc.emailAddress(), (email) => {
				const policy = discordEmailPolicy({ id: '12345678', username: 'ada', email });
				expect(policy.newAccountEmail).toBe('ada@discord.local');
				expect(policy.matchEmail).toBeNull();
			})
		);
	});
});

describe('an account named after a provider id', () => {
	const squatter = async (id: string, confirmed = false) => {
		const db = createSqliteD1();
		await run(
			db,
			'INSERT INTO users (id, email, email_verified_at) VALUES (?, ?, ?)',
			id,
			VICTIM,
			confirmed ? '2026-01-01' : null
		);
		return db;
	};
	const squatterSignsIn = (db: D1Database, email: string | null) =>
		reconcileOAuthAccount({
			db,
			provider: 'discord',
			providerAccountId: '999',
			legacyUserId: 'discord_999',
			email,
			createUser: (id) =>
				run(db, 'INSERT INTO users (id, email) VALUES (?, ?)', id, `${id}@discord.local`),
			updateUser: async () => {}
		});

	it('cannot be reached by that id once the address owner has claimed it', async () => {
		const db = await squatter('discord_999');
		await signIn(db, VICTIM);
		const back = await squatterSignsIn(db, null);
		expect(back.userId).not.toBe('discord_999');
		expect((await waysIn(db, 'discord_999')).providers).toBe(1);
	});

	it('is not merged into another account through that id either', async () => {
		const db = await squatter('discord_999', true);
		await run(db, "INSERT INTO users (id, email) VALUES ('mine', 'squatter@example.com')");
		await expect(squatterSignsIn(db, 'squatter@example.com')).resolves.toEqual({
			userId: 'mine'
		});
		expect(await account(db, 'discord_999')).not.toBeNull();
	});

	it('still opens by id while nobody has confirmed an address', async () => {
		const db = await squatter('discord_999');
		await expect(squatterSignsIn(db, null)).resolves.toMatchObject({ userId: 'discord_999' });
	});
});

describe('the same address on two accounts', () => {
	it('goes to the one that holds it as its own, and drops the extra copy', async () => {
		const db = await planted('attacker@example.com', true);
		await run(
			db,
			"INSERT INTO users (id, email, email_verified_at) VALUES ('real', ?, '2026-01-01')",
			'other@example.com'
		);
		await expect(signIn(db, 'other@example.com')).resolves.toEqual({ userId: 'real' });
		expect((await waysIn(db, 'first')).aliases).toBe(0);
	});
});

describe('linking a second login of the same provider', () => {
	it('does not end the session of a confirmed account', async () => {
		const db = await planted(VICTIM, true);
		await expect(
			reconcileOAuthAccount({
				db,
				provider: 'discord',
				providerAccountId: '1000',
				legacyUserId: 'discord_1000',
				linkingUserId: 'first',
				createUser: async () => {},
				updateUser: async () => {}
			})
		).resolves.toEqual({ userId: 'first', linkedProvider: 'discord' });
	});
});

describe('other ways back into a claimed account', () => {
	it('ends sessions it opened as somebody else and revokes its API keys', async () => {
		const db = await planted();
		await run(db, "INSERT INTO users (id, email) VALUES ('them', 'them@example.com')");
		await run(
			db,
			"INSERT INTO sessions (id, user_id, expires_at, data) VALUES ('as', 'them', '2099-01-01', ?)",
			JSON.stringify({ id: 'them', impersonatorId: 'first' })
		);
		await run(
			db,
			"INSERT INTO sessions (id, user_id, expires_at, data) VALUES ('own', 'them', '2099-01-01', '{}')"
		);
		await run(
			db,
			"INSERT INTO api_keys (id, name, prefix, key_hash, scopes, created_by) VALUES ('k1', 'n', 'p', 'h1', 's', 'first'), ('k2', 'n', 'p', 'h2', 's', 'them')"
		);

		await signIn(db, VICTIM);

		const left = await db.prepare('SELECT id FROM sessions ORDER BY id').all<{ id: string }>();
		expect(left.results.map((r) => r.id)).toEqual(['own']);
		const keys = await db
			.prepare('SELECT id FROM api_keys WHERE revoked_at IS NULL')
			.all<{ id: string }>();
		expect(keys.results.map((r) => r.id)).toEqual(['k2']);
	});

	it('revokes the keys of an account merged into it earlier', async () => {
		const db = await planted();
		await run(db, "INSERT INTO users (id, email) VALUES ('src', 'src@example.com')");
		await run(
			db,
			"INSERT INTO api_keys (id, name, prefix, key_hash, scopes, created_by) VALUES ('k', 'n', 'p', 'h', 's', 'src')"
		);
		await mergeAccounts(db, 'src', 'first');

		await signIn(db, VICTIM);

		const live = await db.prepare('SELECT id FROM api_keys WHERE revoked_at IS NULL').all();
		expect(live.results).toEqual([]);
	});

	it('ends sessions an account merged away had opened as somebody else', async () => {
		const db = await planted();
		await run(
			db,
			"INSERT INTO users (id, email) VALUES ('src', 'src@example.com'), ('them', 't@x.co')"
		);
		await run(
			db,
			"INSERT INTO sessions (id, user_id, expires_at, data) VALUES ('as', 'them', '2099-01-01', ?)",
			JSON.stringify({ id: 'them', impersonatorId: 'src' })
		);

		await mergeAccounts(db, 'src', 'first');

		expect(await db.prepare("SELECT id FROM sessions WHERE id = 'as'").first()).toBeNull();
	});
});
