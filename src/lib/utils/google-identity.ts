/**
 * What a Google sign-in is allowed to say about an account. Pure, so each rule is testable and the
 * callback only applies the answer. Modeled on discord-identity.ts: the address is matched against
 * existing accounts ONLY when Google says it is verified, since matching an unverified one would let
 * whoever registers a Google account with a victim's address take the account over.
 */

export interface GoogleUser {
	sub?: unknown;
	name?: unknown;
	email?: unknown;
	email_verified?: unknown;
	picture?: unknown;
}

/** The stand-in address for an account Google gave no verified email for. Never a real mailbox. */
export const GOOGLE_PLACEHOLDER_DOMAIN = 'google.local';

const SUB = /^\d{5,40}$/;

function text(value: unknown): string | null {
	return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Google's stable account id, or null when the profile does not carry a sane one. */
export function googleSubject(user: GoogleUser): string | null {
	return typeof user.sub === 'string' && SUB.test(user.sub) ? user.sub : null;
}

/** Google sends `email_verified` as a boolean, and some older paths as the string "true". */
export function googleEmailVerified(user: GoogleUser): boolean {
	return user.email_verified === true || user.email_verified === 'true';
}

/** The picture, only when it is https on Google's own image host. */
export function googleAvatarUrl(user: Pick<GoogleUser, 'picture'>): string | null {
	const raw = text(user.picture);
	if (!raw) return null;
	try {
		const url = new URL(raw);
		if (url.protocol !== 'https:') return null;
		if (
			url.hostname !== 'googleusercontent.com' &&
			!url.hostname.endsWith('.googleusercontent.com')
		)
			return null;
		return url.toString();
	} catch {
		return null;
	}
}

export function googleDisplayName(user: GoogleUser): string {
	return text(user.name) ?? text(user.email)?.split('@')[0] ?? 'Google user';
}

export interface GoogleEmailPolicy {
	/** The address another account may be matched on: only a verified one. */
	matchEmail: string | null;
	/** The address to store on a new account: the verified one, else a placeholder. */
	newAccountEmail: string;
}

export function googleEmailPolicy(user: GoogleUser): GoogleEmailPolicy {
	const email = text(user.email)?.toLowerCase() ?? null;
	const verified = email !== null && googleEmailVerified(user) && /^\S+@\S+\.\S+$/.test(email);
	const sub = googleSubject(user) ?? 'unknown';
	return {
		matchEmail: verified ? email : null,
		newAccountEmail: verified ? email! : `google_${sub}@${GOOGLE_PLACEHOLDER_DOMAIN}`
	};
}
