import { redirect } from '@sveltejs/kit';
import { readAnalyticsConfig } from '$lib/server/analytics-config';
import { readStatsTokenMeta } from '$lib/server/stats-token';
import { canManageStatsConnection } from '$lib/server/stats-guard';
import { publicOrigin } from '$lib/utils/public-origin';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, platform, url, request }) => {
	// The admin layout has already established an admin session. This narrows to
	// the owner, and redirects rather than throwing so a stats-only admin who
	// followed a link lands back on the dashboard instead of an error page. The
	// API enforces the same rule on its own — hidden UI is not authorization.
	if (!canManageStatsConnection(locals.user)) {
		throw redirect(302, '/admin');
	}

	const kv = platform?.env?.KV;
	const [config, statsToken] = await Promise.all([readAnalyticsConfig(kv), readStatsTokenMeta(kv)]);
	// The origin the visitor used, for the one-click dashboard link (docs/ADMIN_STATS.md).
	return { config, statsToken, siteOrigin: publicOrigin(url, request.headers) };
};
