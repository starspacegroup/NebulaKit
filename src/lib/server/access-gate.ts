import { error, redirect } from '@sveltejs/kit';
import {
	canSignIn,
	canSignUp,
	parseAllowlist,
	parseAllowSignups,
	type AccessGateConfig,
	type GatedIdentity
} from '$lib/access/access-gate';
import { readSiteSetting, writeSiteSetting } from '$lib/server/site-settings';

export const ALLOW_SIGNUPS_KEY = 'access_allow_signups';
export const LOGIN_ALLOWLIST_KEY = 'access_login_allowlist';

/**
 * The effective config. A deploy-time environment value (`ALLOW_SIGNUPS`,
 * `LOGIN_ALLOWLIST`) wins over the admin setting, so an operator can pin the
 * policy; otherwise the admin setting applies; otherwise the site is open.
 * An unreadable setting reads as open: the default is open, and a missing
 * table must not lock people out.
 */
export async function loadAccessConfig(
	platform: App.Platform | undefined
): Promise<AccessGateConfig> {
	const env = platform?.env;
	const db = env?.DB;
	const [storedSignups, storedList] = await Promise.all([
		env?.ALLOW_SIGNUPS === undefined ? readSiteSetting(db, ALLOW_SIGNUPS_KEY) : null,
		env?.LOGIN_ALLOWLIST === undefined ? readSiteSetting(db, LOGIN_ALLOWLIST_KEY) : null
	]);
	return {
		allowSignups: parseAllowSignups(env?.ALLOW_SIGNUPS ?? storedSignups),
		loginAllowlist: parseAllowlist(env?.LOGIN_ALLOWLIST ?? storedList)
	};
}

export async function saveAccessConfig(
	db: import('@cloudflare/workers-types').D1Database,
	input: { allowSignups: boolean; loginAllowlist: string }
): Promise<AccessGateConfig> {
	const list = parseAllowlist(input.loginAllowlist).slice(0, 200);
	await writeSiteSetting(db, ALLOW_SIGNUPS_KEY, input.allowSignups ? 'true' : 'false');
	await writeSiteSetting(db, LOGIN_ALLOWLIST_KEY, list.join(','));
	return { allowSignups: input.allowSignups, loginAllowlist: list };
}

/** Throws 403 unless this identity may create an account. For JSON routes. */
export async function assertSignupAllowed(
	platform: App.Platform | undefined,
	identity: GatedIdentity
): Promise<void> {
	const config = await loadAccessConfig(platform);
	if (!canSignUp(config, identity)) throw error(403, 'Account creation is closed.');
}

/** Throws 403 unless this identity may open a session. For JSON routes. */
export async function assertSignInAllowed(
	platform: App.Platform | undefined,
	identity: GatedIdentity
): Promise<void> {
	const config = await loadAccessConfig(platform);
	if (!canSignIn(config, identity)) throw error(403, 'Sign-in is restricted to approved accounts.');
}

/** OAuth variants redirect back to the sign-in page instead of rendering JSON. */
export async function redirectUnlessSignupAllowed(
	platform: App.Platform | undefined,
	identity: GatedIdentity
): Promise<void> {
	const config = await loadAccessConfig(platform);
	if (!canSignUp(config, identity)) throw redirect(302, '/auth/login?error=signups_closed');
}

export async function redirectUnlessSignInAllowed(
	platform: App.Platform | undefined,
	identity: GatedIdentity
): Promise<void> {
	const config = await loadAccessConfig(platform);
	if (!canSignIn(config, identity)) throw redirect(302, '/auth/login?error=login_restricted');
}
