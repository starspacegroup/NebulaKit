/**
 * Redirects with undo: a delete leaves a snapshot that can be put back.
 *
 * Redirects are small rows an admin retypes easily, so only deletes are kept
 * (no per-edit versions). A restore runs the same checks as a new redirect:
 * the target must still be safe and must not make a loop.
 */
import type { D1Database } from '@cloudflare/workers-types';
import {
	allowedRedirectHosts,
	createRedirect,
	deleteRedirect,
	listRedirects,
	validateRedirect,
	wouldLoop
} from './redirects';
import { getRevision, markRestored, recordRevision, revisionsEnabled } from './revisions';

export async function deleteRedirectWithHistory(
	db: D1Database,
	id: number,
	actor?: string | null
): Promise<{ deleted: boolean; revisionId: string | null }> {
	if (!(await revisionsEnabled(db))) {
		await deleteRedirect(db, id);
		return { deleted: true, revisionId: null };
	}
	const existing = (await listRedirects(db)).find((r) => r.id === id);
	if (!existing) return { deleted: false, revisionId: null };
	const revisionId = await recordRevision(db, {
		entityType: 'redirect',
		entityId: String(existing.id),
		label: `${existing.fromPath} → ${existing.toPath}`,
		action: 'delete',
		snapshot: { fromPath: existing.fromPath, toPath: existing.toPath, status: existing.status },
		actor
	});
	await deleteRedirect(db, id);
	return { deleted: true, revisionId };
}

export async function restoreRedirectRevision(
	db: D1Database,
	revisionId: string,
	extraHosts: string | undefined,
	actor?: string | null
): Promise<{ ok: true; label: string } | { ok: false; error: string }> {
	const revision = await getRevision(db, revisionId);
	if (!revision || revision.entityType !== 'redirect' || revision.action !== 'delete') {
		return { ok: false, error: 'That revision no longer exists.' };
	}
	if (revision.restoredAt) return { ok: false, error: 'That redirect was already restored.' };
	const checked = validateRedirect(
		{
			fromPath: String(revision.snapshot.fromPath ?? ''),
			toPath: String(revision.snapshot.toPath ?? ''),
			status: Number(revision.snapshot.status)
		},
		allowedRedirectHosts(extraHosts)
	);
	if (!checked.ok) return { ok: false, error: checked.error };
	if (await wouldLoop(db, checked.value.fromPath, checked.value.toPath)) {
		return { ok: false, error: 'Restoring it now would send visitors in a circle.' };
	}
	try {
		await createRedirect(db, checked.value);
	} catch {
		return { ok: false, error: 'A redirect for that old address already exists.' };
	}
	await markRestored(db, revision.id);
	await recordRevision(db, {
		entityType: 'redirect',
		entityId: revision.entityId,
		label: revision.label,
		action: 'restore',
		snapshot: revision.snapshot,
		actor
	});
	return { ok: true, label: revision.label };
}
