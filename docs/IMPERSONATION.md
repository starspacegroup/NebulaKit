# Admin impersonation

Idea from AgapeVerse, rebuilt on this template's opaque sessions.

- **Pure rule** (`src/lib/access/impersonation.ts`, property-tested): the actor holds `users-manage`;
  target is not the actor and not the owner; target ranks strictly below the actor
  (`canActOn`); an actor already impersonating cannot start another. The session's areas are the
  target's, clamped to those the actor holds (`impersonatedPermissions`).
- **Server-side actor**: the start route writes `impersonatorId` into `sessions.data`. The cookie is
  still an opaque token; nothing in a request can set the actor.
- **Re-read every request**: `authHandler` loads the actor from `users` / `user_permissions`
  (`resolveImpersonation`) and re-applies the rule. A demoted, deleted or outranked actor, or a
  target promoted to the actor's level, ends the session (cookie cleared). Fail closed.
- **Start**: `POST /api/admin/users/[id]/impersonate`. JSON only (a cross-site form cannot send it).
  Retires the actor's session. 1 day lifetime. Refusals are audited as `user.impersonate_denied`.
- **Stop**: `POST /api/auth/impersonation/stop`. The actor comes from server state, the new actor
  session is built from their current row, the impersonation row is deleted (no cookie replay).
  Audited as `user.impersonate_stop`; start is `user.impersonate_start`. Not a GET, unlike the source.
- **Audit while impersonating**: mutations audited by `AUDIT_RULES` are recorded under the real
  actor, with `asUser` in the detail.
- **UI**: `ImpersonationBanner` in the root layout (always visible, Stop button); "Sign in as" button
  per row on `/admin/users`, disabled with the reason.

Limits: PII reveal is the target's, i.e. none; the owner is not impersonatable at all, by design.
