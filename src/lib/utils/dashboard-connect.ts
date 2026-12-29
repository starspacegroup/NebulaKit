/**
 * The one-click "Add to StarSpace Dashboard" link (docs/ADMIN_STATS.md, "One-click connect").
 *
 * Pure and dependency-free. The site origin, the token, and the site name go in the URL
 * FRAGMENT, never the query string: a fragment is not sent to any server, not logged, and not
 * put in a Referer header. The target is always the configured dashboard origin, over https.
 */
export const CONNECT_PATH = '/connect/nebulakit';

export interface DashboardConnectInput {
	/** The configured dashboard URL (`DASHBOARD_URL` in site.config.ts). */
	dashboardUrl: string;
	/** This site's public origin, from `publicOrigin()`. */
	siteOrigin: string;
	/** The freshly issued plaintext stats token. */
	token: string;
	/** Human name of this site. */
	siteName: string;
}

/** The dashboard origin, or throws when it is not a plain https origin. */
export function dashboardOrigin(dashboardUrl: string): string {
	let parsed: URL;
	try {
		parsed = new URL(dashboardUrl);
	} catch {
		throw new Error('DASHBOARD_URL is not a valid URL');
	}
	if (parsed.protocol !== 'https:') throw new Error('DASHBOARD_URL must be https');
	return parsed.origin;
}

export function buildDashboardConnectUrl(input: DashboardConnectInput): string {
	const origin = dashboardOrigin(input.dashboardUrl);
	const fragment =
		`site=${encodeURIComponent(input.siteOrigin)}` +
		`&token=${encodeURIComponent(input.token)}` +
		`&name=${encodeURIComponent(input.siteName)}`;
	return `${origin}${CONNECT_PATH}#${fragment}`;
}
