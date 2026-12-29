import { error, json } from '@sveltejs/kit';
import { auditFromReport, auditablePaths, saveAudit } from '$lib/server/lighthouse';
import { authorizeCronRequest } from '$lib/server/scheduler/authorize';
import { site } from '$lib/site.config';
import type { RequestHandler } from './$types';

/**
 * How scores reach /admin/lighthouse without Google's PageSpeed API (whose keyless quota is shared by
 * everyone and is usually used up). Something that can run Lighthouse itself, the GitHub Action in
 * `.github/workflows/lighthouse.yml` or `bun run lighthouse:report`, asks which pages to audit (GET)
 * and sends each result back (POST). Same `CRON_SECRET` bearer as the /api/cron routes; it is not
 * under /api/cron because it is not a scheduled job of this app (the registry test requires one).
 */
export const GET: RequestHandler = ({ request, platform }) => {
	authorizeCronRequest(request, platform?.env);
	return json({ origin: site.url, paths: auditablePaths() });
};

export const POST: RequestHandler = async ({ request, platform }) => {
	authorizeCronRequest(request, platform?.env);
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The site database is not available');
	const body = await request.json().catch(() => null);
	const result = auditFromReport(body);
	if ('problem' in result) throw error(422, result.problem);
	await saveAudit(db, result.audit);
	return json({ saved: result.audit.path, performance: result.audit.performance });
};
