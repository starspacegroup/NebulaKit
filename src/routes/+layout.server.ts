import { loadLayoutChrome } from '$lib/server/layout-chrome';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, platform, depends }) => {
	// Re-run when an admin changes something the palette shows (invalidate('app:palette')).
	depends?.('app:palette');
	// The chrome (AI flag, palette items, GA id) is the same for every visitor, so it is
	// shared for a few minutes; an admin reads it fresh (src/lib/server/layout-chrome.ts).
	// The Google Analytics id is sent for every path: the per-page exclusion happens
	// client-side, because this load does not re-run on client-side navigation.
	const admin = !!(locals.user?.isAdmin || locals.user?.isOwner);
	const chrome = await loadLayoutChrome(platform, admin);
	return { user: locals.user || null, ...chrome };
};
