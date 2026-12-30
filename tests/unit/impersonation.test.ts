import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import type { D1Database } from '@cloudflare/workers-types';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { can, PERMISSIONS } from '../../src/lib/access/permissions';
import { canActOn, effectiveRole, type Role } from '../../src/lib/access/roles';
import { canImpersonate, impersonatedPermissions } from '../../src/lib/access/impersonation';
import { authHandler } from '../../src/hooks.server';
import { createAuthSession } from '../../src/lib/utils/db';
import { buildSessionCookieHeader, createSessionUser } from '../../src/lib/utils/session';
import { POST as start } from '../../src/routes/api/admin/users/[id]/impersonate/+server';
import { POST as stop } from '../../src/routes/api/auth/impersonation/stop/+server';

// happy-dom hides Set-Cookie from Response.headers, so read the token the route put in the cookie.
vi.mock('../../src/lib/utils/session', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../src/lib/utils/session')>();
	return { ...actual, buildSessionCookieHeader: vi.fn(actual.buildSessionCookieHeader) };
});
const issuedToken = () => vi.mocked(buildSessionCookieHeader).mock.calls.at(-1)![0];

const roles: Role[] = ['user', 'admin', 'superadmin', 'owner'];
const actorOf = (role: Role, permissions: string[] = []) => ({
	id: 'a',
	role,
	isOwner: role === 'owner',
	permissions
});
const roleArb = fc.constantFrom(...roles);
const permsArb = fc.subarray([...PERMISSIONS]);

describe('canImpersonate (properties)', () => {
	it('never reaches the owner, a peer, a superior or yourself', () => {
		fc.assert(
			fc.property(roleArb, roleArb, permsArb, fc.boolean(), (a, t, perms, same) => {
				const actor = actorOf(a, perms);
				const target = { id: same ? 'a' : 't', role: t };
				const d = canImpersonate(actor, target);
				if (d.ok) {
					expect(t).not.toBe('owner');
					expect(canActOn(effectiveRole(actor), t)).toBe(true);
					expect(same).toBe(false);
					expect(can(actor, 'users-manage')).toBe(true);
				}
			})
		);
	});

	it('is allowed whenever every condition holds, and chains are refused', () => {
		fc.assert(
			fc.property(roleArb, roleArb, permsArb, (a, t, perms) => {
				const actor = actorOf(a, perms);
				const should = t !== 'owner' && canActOn(a, t) && can(actor, 'users-manage');
				expect(canImpersonate(actor, { id: 't', role: t }).ok).toBe(should);
				expect(canImpersonate({ ...actor, impersonating: true }, { id: 't', role: t }).ok).toBe(
					false
				);
			})
		);
	});

	it('grants a session no area the actor does not hold', () => {
		fc.assert(
			fc.property(roleArb, permsArb, permsArb, (a, actorPerms, targetPerms) => {
				const actor = { id: 'a', role: a, permissions: actorPerms };
				for (const p of impersonatedPermissions(actor, targetPerms)) {
					expect(can(actor, p)).toBe(true);
					expect(targetPerms).toContain(p);
				}
			})
		);
		expect(impersonatedPermissions({ isOwner: true }, undefined)).toEqual([]);
	});

	it('says why it refuses', () => {
		const admin = { id: 'a', role: 'admin' as Role, permissions: ['users-manage'] };
		expect(canImpersonate({ id: 'a', role: 'user' }, { id: 't', role: 'user' }).reason).toMatch(
			/permission/
		);
		expect(canImpersonate(admin, { id: 'a', role: 'user' }).reason).toMatch(/yourself/);
		expect(
			canImpersonate({ ...actorOf('owner'), id: 'o' }, { id: 't', role: 'owner' }).reason
		).toMatch(/owner/);
		expect(canImpersonate(admin, { id: 't', role: 'admin' }).reason).toMatch(/below/);
		expect(
			canImpersonate({ ...admin, impersonating: true }, { id: 't', role: 'user' }).reason
		).toMatch(/Stop/);
	});
});

let db: D1Database;
const OWNER_ID = 'owner-1';
const env = () => ({ DB: db, GITHUB_OWNER_ID: OWNER_ID });
const platform = () => ({ env: env() }) as never;

async function addUser(id: string, role: string, perms: string[] = []) {
	await db
		.prepare('INSERT INTO users (id, email, name, is_admin, role) VALUES (?, ?, ?, ?, ?)')
		.bind(id, `${id}@x.co`, id, role === 'user' ? 0 : 1, role === 'owner' ? 'user' : role)
		.run();
	for (const p of perms)
		await db
			.prepare('INSERT INTO user_permissions (user_id, permission) VALUES (?, ?)')
			.bind(id, p)
			.run();
}

async function sessionFor(id: string, extra: object = {}) {
	const row = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<any>();
	return createAuthSession(db, {
		...createSessionUser({ ...row, isOwner: id === OWNER_ID }),
		...extra
	});
}

async function hook(token: string) {
	const deleted = vi.fn();
	const event: any = {
		cookies: { get: () => token, delete: deleted },
		platform: platform(),
		locals: {},
		url: new URL('https://x.example/admin'),
		request: new Request('https://x.example/admin')
	};
	await authHandler({ event, resolve: async () => new Response('ok') });
	return { user: event.locals.user, deleted };
}

beforeEach(async () => {
	vi.mocked(buildSessionCookieHeader).mockClear();
	db = createSqliteD1();
	await addUser(OWNER_ID, 'owner');
	await addUser('sa', 'superadmin');
	await addUser('adm', 'admin', ['users-manage', 'users', 'cms']);
	await addUser('adm2', 'admin', ['cms']);
	await addUser('bob', 'user');
});

function call(
	fn: (event: never) => Response | Promise<Response>,
	opts: { user: any; id?: string; token?: string; json?: boolean }
) {
	const cookies = { get: () => opts.token, delete: vi.fn(), set: vi.fn() };
	const request = new Request('http://x/', {
		method: 'POST',
		headers: opts.json === false ? {} : { 'content-type': 'application/json' },
		body: '{}'
	});
	return fn({
		locals: { user: opts.user },
		params: { id: opts.id },
		platform: platform(),
		request,
		cookies,
		url: new URL('https://x.example/')
	} as never);
}

const audits = async () =>
	(
		await db
			.prepare('SELECT action, actor_id, target_id FROM admin_actions ORDER BY rowid')
			.all<any>()
	).results;

describe('the auth hook re-reads the actor on every request', () => {
	it('resolves the target with the actor attached, and clamps areas', async () => {
		const token = await sessionFor('adm2', { impersonatorId: 'sa' });
		const { user } = await hook(token);
		expect(user).toMatchObject({ id: 'adm2', role: 'admin', impersonator: { id: 'sa' } });
		expect(user.permissions).toEqual(['cms']);
	});

	it('ends the session when the actor is demoted, deleted, or outranked', async () => {
		const token = await sessionFor('bob', { impersonatorId: 'adm' });
		expect((await hook(token)).user?.impersonator?.id).toBe('adm');
		await db.prepare("DELETE FROM user_permissions WHERE user_id = 'adm'").run();
		const lost = await hook(token);
		expect(lost.user).toBeUndefined();
		expect(lost.deleted).toHaveBeenCalled();
		await db
			.prepare("INSERT INTO user_permissions VALUES ('adm','users-manage')")
			.run()
			.catch(() => {});
		const t2 = await sessionFor('bob', { impersonatorId: 'ghost' });
		expect((await hook(t2)).user).toBeUndefined();
		const t3 = await sessionFor('sa', { impersonatorId: 'adm' });
		expect((await hook(t3)).user).toBeUndefined();
	});

	it('an ordinary session is untouched and has no impersonator', async () => {
		expect((await hook(await sessionFor('bob'))).user?.impersonator).toBeUndefined();
	});
});

describe('start and stop', () => {
	it('an admin with users-manage signs in as a user, audited with the real actor', async () => {
		const own = await sessionFor('adm');
		const actor = (await hook(own)).user;
		const res = await call(start, { user: actor, id: 'bob', token: own });
		expect(res.status).toBe(200);
		expect(issuedToken()).toMatch(/^[\w-]{20,}$/);
		expect(await audits()).toEqual([
			{ action: 'user.impersonate_start', actor_id: 'adm', target_id: 'bob' }
		]);
		const token = issuedToken();
		const { user } = await hook(token);
		expect(user).toMatchObject({ id: 'bob', impersonator: { id: 'adm' } });
	});

	it('refuses (and audits) the owner, peers, yourself, chains, no-permission and non-JSON', async () => {
		const adm = (await hook(await sessionFor('adm'))).user;
		const sa = (await hook(await sessionFor('sa'))).user;
		await expect(call(start, { user: adm, id: OWNER_ID })).rejects.toMatchObject({ status: 403 });
		await expect(call(start, { user: sa, id: OWNER_ID })).rejects.toMatchObject({ status: 403 });
		await expect(call(start, { user: adm, id: 'adm2' })).rejects.toMatchObject({ status: 403 });
		await expect(call(start, { user: adm, id: 'adm' })).rejects.toMatchObject({ status: 403 });
		const adm2 = (await hook(await sessionFor('adm2'))).user;
		await expect(call(start, { user: adm2, id: 'bob' })).rejects.toMatchObject({ status: 403 });
		const chained = (await hook(await sessionFor('bob', { impersonatorId: 'adm' }))).user;
		await expect(call(start, { user: chained, id: 'bob' })).rejects.toMatchObject({ status: 403 });
		await expect(call(start, { user: adm, id: 'bob', json: false })).rejects.toMatchObject({
			status: 415
		});
		await expect(call(start, { user: null, id: 'bob' })).rejects.toMatchObject({ status: 401 });
		await expect(call(start, { user: adm, id: 'nobody' })).rejects.toMatchObject({ status: 404 });
		const rows = await audits();
		expect(rows.length).toBeGreaterThanOrEqual(5);
		expect(rows.every((r: any) => r.action === 'user.impersonate_denied')).toBe(true);
		const a = await call(start, { user: sa, id: 'adm', token: await sessionFor('sa') });
		expect(a.status).toBe(200);
	});

	it('stop restores the actor from the CURRENT row and deletes the impersonation session', async () => {
		const own = await sessionFor('adm');
		const adm = (await hook(own)).user;
		const started = await call(start, { user: adm, id: 'bob', token: own });
		const token = issuedToken();
		expect(started.status).toBe(200);
		const impersonated = (await hook(token)).user;
		await db.prepare("UPDATE users SET name = 'Renamed' WHERE id = 'adm'").run();
		const res = await call(stop, { user: impersonated, token });
		expect(res.status).toBe(200);
		expect((await hook(token)).user).toBeUndefined();
		const restored = issuedToken();
		const back = (await hook(restored)).user;
		expect(back).toMatchObject({ id: 'adm', name: 'Renamed' });
		expect(back.impersonator).toBeUndefined();
		const rows = await audits();
		expect(rows.map((r: any) => r.action)).toEqual([
			'user.impersonate_start',
			'user.impersonate_stop'
		]);
		expect(rows[1]).toMatchObject({ actor_id: 'adm', target_id: 'bob' });
	});

	it('stop needs an impersonation, JSON, and handles a vanished actor or database', async () => {
		const adm = (await hook(await sessionFor('adm'))).user;
		await expect(call(stop, { user: adm })).rejects.toMatchObject({ status: 400 });
		await expect(call(stop, { user: null })).rejects.toMatchObject({ status: 400 });
		const imp = (await hook(await sessionFor('bob', { impersonatorId: 'adm' }))).user;
		await expect(call(stop, { user: imp, json: false })).rejects.toMatchObject({ status: 415 });
		await db.prepare("DELETE FROM users WHERE id = 'adm'").run();
		const res = await call(stop, { user: imp, token: 'gone' });
		expect((await res.json()).redirectTo).toBe('/auth/login');
		expect(vi.mocked(buildSessionCookieHeader)).not.toHaveBeenCalled();
	});
});

describe('a session that ended in the meantime gives nothing back', () => {
	const sessions = async () =>
		(await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>())!.n;

	it('start and stop open no session', async () => {
		const own = await sessionFor('adm');
		const actor = (await hook(own)).user;
		await db.prepare('DELETE FROM sessions').run();
		await expect(call(start, { user: actor, id: 'bob', token: own })).rejects.toMatchObject({
			status: 401
		});
		await expect(call(start, { user: actor, id: 'bob' })).rejects.toMatchObject({ status: 401 });
		expect(await sessions()).toBe(0);

		const token = await sessionFor('bob', { impersonatorId: 'adm' });
		const imp = (await hook(token)).user;
		await db.prepare('DELETE FROM sessions').run();
		const res = await call(stop, { user: imp, token });
		expect((await res.json()).redirectTo).toBe('/auth/login');
		expect(await sessions()).toBe(0);
	});
});

describe('ImpersonationBanner', () => {
	it('shows only during an impersonation and stops through the API', async () => {
		const { render, screen, fireEvent, cleanup } = await import('@testing-library/svelte');
		const Banner = (await import('../../src/lib/components/ImpersonationBanner.svelte')).default;
		render(Banner, { props: { user: { name: 'Bob', login: 'bob' } } });
		expect(screen.queryByTestId('impersonation-banner')).toBeNull();
		cleanup();

		const assign = vi.fn();
		vi.stubGlobal('location', { ...window.location, assign });
		const fetchMock = vi.fn(
			async () => new Response(JSON.stringify({ redirectTo: '/admin/users' }))
		);
		vi.stubGlobal('fetch', fetchMock);
		render(Banner, {
			props: { user: { name: 'Bob', login: 'bob', impersonator: { login: 'adm' } } }
		});
		expect(screen.getByTestId('impersonation-banner').textContent).toContain('adm');
		await fireEvent.click(screen.getByRole('button', { name: 'Stop impersonating' }));
		await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/admin/users'));
		expect(fetchMock).toHaveBeenCalledWith(
			'/api/auth/impersonation/stop',
			expect.objectContaining({ method: 'POST' })
		);
		cleanup();
	});
});
