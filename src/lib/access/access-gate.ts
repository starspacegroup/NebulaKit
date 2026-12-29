/**
 * Who may create an account and who may sign in. Pure: no platform, no D1.
 *
 * Both controls are OPEN by default, so an install that never touches them
 * behaves as before:
 *
 *  - `allowSignups` (default true): false refuses to create any new account
 *    (password sign-up and first-time OAuth).
 *  - `loginAllowlist` (default empty = everyone): when it holds addresses,
 *    only those and the owner may open a new session.
 *
 * The owner passes both gates, so switching either on cannot lock the person
 * who did it out, and a fresh install's first owner can still be created.
 * Existing sessions are untouched: `authHandler` never consults this module.
 */

export interface AccessGateConfig {
	allowSignups: boolean;
	/** Lowercased addresses; empty means no restriction. */
	loginAllowlist: string[];
}

export const OPEN_ACCESS: AccessGateConfig = { allowSignups: true, loginAllowlist: [] };

export interface GatedIdentity {
	email: string;
	isOwner: boolean;
}

/** Parse a comma/space/newline separated list; lowercase, trimmed, deduped, blanks dropped. */
export function parseAllowlist(raw: unknown): string[] {
	if (typeof raw !== 'string') return [];
	const out = new Set<string>();
	for (const part of raw.split(/[\s,;]+/)) {
		const entry = part.trim().toLowerCase();
		if (entry) out.add(entry);
	}
	return [...out];
}

/** Only an explicit "false" (or "0", "no", "off") closes signups; anything else stays open. */
export function parseAllowSignups(raw: unknown): boolean {
	if (typeof raw !== 'string') return true;
	return !['false', '0', 'no', 'off'].includes(raw.trim().toLowerCase());
}

export function canSignUp(config: AccessGateConfig, identity: GatedIdentity): boolean {
	return identity.isOwner || config.allowSignups;
}

export function canSignIn(config: AccessGateConfig, identity: GatedIdentity): boolean {
	if (identity.isOwner) return true;
	if (config.loginAllowlist.length === 0) return true;
	return config.loginAllowlist.includes(identity.email.trim().toLowerCase());
}
