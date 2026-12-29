/**
 * Who may sign in as someone else (docs/IMPERSONATION.md). Pure: no platform, no D1.
 *
 * The rule, from the stored rows and re-evaluated on EVERY request:
 *  - the actor holds `users-manage` (owner and superadmin hold it implicitly);
 *  - never yourself, never the owner;
 *  - the target ranks strictly BELOW the actor (the role ladder of roles.ts), so an
 *    impersonation can never reach a peer or a superior;
 *  - an actor who is already impersonating cannot start another one (no chains).
 * While impersonating, the session holds the target's role and the target's areas
 * clamped to what the actor holds, so it can never grant more than the actor has.
 */
import { can, type Permission, PERMISSIONS, type PermissionSubject } from './permissions';
import { canActOn, effectiveRole, type Role, type RoleDecision } from './roles';

export interface ImpersonationActor extends PermissionSubject {
	id: string;
	/** True when the actor's current session is itself an impersonation. */
	impersonating?: boolean;
}

export interface ImpersonationTarget {
	id: string;
	role: Role;
}

export function canImpersonate(
	actor: ImpersonationActor,
	target: ImpersonationTarget
): RoleDecision {
	if (actor.impersonating)
		return { ok: false, reason: 'Stop impersonating before starting another.' };
	if (!can(actor, 'users-manage')) {
		return { ok: false, reason: 'You do not have permission to impersonate users.' };
	}
	if (actor.id === target.id) return { ok: false, reason: 'You cannot impersonate yourself.' };
	if (target.role === 'owner') {
		return { ok: false, reason: 'The owner cannot be impersonated.' };
	}
	if (!canActOn(effectiveRole(actor), target.role)) {
		return { ok: false, reason: 'You can only impersonate someone below your own role.' };
	}
	return { ok: true };
}

/** The areas an impersonated session holds: the target's, and only those the actor also holds. */
export function impersonatedPermissions(
	actor: PermissionSubject,
	targetPermissions: readonly string[] | null | undefined
): Permission[] {
	return PERMISSIONS.filter((p) => (targetPermissions ?? []).includes(p) && can(actor, p));
}
