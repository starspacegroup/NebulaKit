/**
 * Impersonation, server half (docs/IMPERSONATION.md). The real actor lives only
 * in `sessions.data` (`impersonatorId`), written by the server when the session
 * is created; nothing in a request can set it. `authHandler` calls
 * `resolveImpersonation` on every request, which re-reads the ACTOR from D1 and
 * re-applies the pure rule, so demoting the actor (or promoting the target)
 * ends the impersonation on the next click.
 */
import type { D1Database } from '@cloudflare/workers-types';
import { parsePermissions, type Permission } from '$lib/access/permissions';
import {
	canImpersonate,
	impersonatedPermissions,
	type ImpersonationActor
} from '$lib/access/impersonation';
import { effectiveRole } from '$lib/access/roles';
import { resolveOwnerStatus } from '$lib/utils/auth-identity';
import { deleteSession, replaceAuthSession } from '$lib/utils/db';
import { createSessionUser, type SessionUser } from '$lib/utils/session';

export const IMPERSONATION_DAYS = 1;

interface ActorRow {
	id: string;
	email: string;
	name: string | null;
	github_login: string | null;
	github_avatar_url: string | null;
	is_admin: number;
	can_view_stats?: number;
	role?: string | null;
}

export interface LoadedActor extends ImpersonationActor {
	row: ActorRow;
	isOwner: boolean;
}

/** Read the actor's CURRENT identity and privileges from D1. Null when gone. */
export async function loadActor(
	db: D1Database,
	platform: App.Platform | undefined,
	actorId: string
): Promise<LoadedActor | null> {
	let row: ActorRow | null;
	try {
		row = await db
			.prepare(
				`SELECT id, email, name, github_login, github_avatar_url, is_admin, can_view_stats, role
				 FROM users WHERE id = ?`
			)
			.bind(actorId)
			.first<ActorRow>();
	} catch {
		return null;
	}
	if (!row) return null;
	const isOwner = await resolveOwnerStatus(platform, row);
	const role = effectiveRole({ isOwner, role: row.role, isAdmin: row.is_admin === 1 });
	let permissions: Permission[] = [];
	if (role === 'admin') {
		try {
			const rows = await db
				.prepare('SELECT permission FROM user_permissions WHERE user_id = ?')
				.bind(row.id)
				.all<{ permission: string }>();
			permissions = parsePermissions((rows.results ?? []).map((r) => r.permission));
		} catch {
			permissions = [];
		}
		if (row.can_view_stats === 1 && !permissions.includes('stats')) permissions.push('stats');
	}
	return { id: row.id, role, isOwner, permissions, row };
}

/**
 * For the auth hook: given the target the session names and the actor id stored
 * with it, return the identity to use for this request, or null to end the session.
 */
export async function resolveImpersonation(
	db: D1Database,
	platform: App.Platform | undefined,
	actorId: string,
	target: NonNullable<App.Locals['user']>
): Promise<NonNullable<App.Locals['user']> | null> {
	const actor = await loadActor(db, platform, actorId);
	if (!actor) return null;
	const targetRole = effectiveRole(target);
	if (!canImpersonate(actor, { id: target.id, role: targetRole }).ok) return null;
	const permissions = impersonatedPermissions(actor, target.permissions);
	return {
		...target,
		permissions,
		canViewStats: Boolean(target.canViewStats) && permissions.includes('stats'),
		impersonator: {
			id: actor.id,
			login: actor.row.github_login || actor.row.email.split('@')[0] || actor.row.email,
			name: actor.row.name ?? undefined
		}
	};
}

/** The stored payload for an impersonation session: the target, tagged with the real actor. */
export function impersonationPayload(target: SessionUser, actorId: string): SessionUser {
	return { ...target, impersonatorId: actorId };
}

/**
 * Start: a fresh session as `target` in place of the actor's own, in one step. Null when the
 * actor's session ended in the meantime.
 */
export async function openImpersonationSession(
	db: D1Database,
	target: SessionUser,
	actorId: string,
	actorSessionToken: string | undefined
): Promise<string | null> {
	if (!actorSessionToken) return null;
	return replaceAuthSession(
		db,
		impersonationPayload(target, actorId),
		actorSessionToken,
		IMPERSONATION_DAYS
	);
}

/**
 * Stop: rebuild the actor's session from their CURRENT row in place of the impersonation row.
 * Null when the actor is gone, or the impersonation was ended in the meantime.
 */
export async function restoreActorSession(
	db: D1Database,
	platform: App.Platform | undefined,
	actorId: string,
	impersonationToken: string | undefined
): Promise<string | null> {
	if (!impersonationToken) return null;
	const actor = await loadActor(db, platform, actorId);
	if (!actor) {
		await deleteSession(db, impersonationToken).catch(() => {});
		return null;
	}
	return replaceAuthSession(
		db,
		createSessionUser({ ...actor.row, isOwner: actor.isOwner, isAdmin: actor.role !== 'user' }),
		impersonationToken
	);
}
