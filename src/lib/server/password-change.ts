/**
 * Who may change how the signed-in account is signed in to. Setting a new password needs the current
 * one. Adding a login (a first password, a provider, a merged account) needs a recent sign-in, so an
 * old borrowed session cannot add one. Neither is allowed while signed in as someone else. The rule
 * is proved in dafny/AccountGuard.dfy.
 */
import { getAuthSession } from '$lib/utils/db';
import { verifyPassword } from '$lib/utils/passwords';
import type { D1Database } from '@cloudflare/workers-types';
import BigNumber from 'bignumber.js';
import { AccountGuardCore } from './generated/account-guard-core.js';

const core = AccountGuardCore.__default;

export const FRESH_SIGN_IN_SECONDS: number = core.FreshSignInSeconds.toNumber();

export type PasswordChange = 'ok' | 'impersonating' | 'wrong-password' | 'stale-sign-in';

const RESULTS: PasswordChange[] = ['ok', 'impersonating', 'wrong-password', 'stale-sign-in'];

export async function mayChangePassword(input: {
	impersonating: boolean;
	passwordHash: string | null;
	currentPassword: string;
	/** Seconds since this session was created; null when unknown. */
	sessionAgeSeconds: number | null;
}): Promise<PasswordChange> {
	const { impersonating, passwordHash, currentPassword, sessionAgeSeconds } = input;
	const currentOk =
		!impersonating && passwordHash !== null && currentPassword !== ''
			? await verifyPassword(currentPassword, passwordHash)
			: false;
	const decision = core.PasswordChange(
		impersonating,
		passwordHash !== null,
		currentOk,
		new BigNumber(sessionAgeSeconds ?? -1)
	);
	return RESULTS[decision.toNumber()];
}

export interface SignIn {
	impersonating: boolean;
	/** Seconds since the person last signed in; null when unknown. */
	ageSeconds: number | null;
}

/** What the stored session says about how this person signed in. */
export async function readSignIn(
	db: D1Database,
	sessionToken: string | undefined
): Promise<SignIn> {
	const session = sessionToken ? await getAuthSession(db, sessionToken) : null;
	return {
		impersonating: Boolean(session?.impersonatorId),
		ageSeconds: session?.signedInAt ? Math.floor(Date.now() / 1000) - session.signedInAt : null
	};
}

/** Whether this session may add a way to sign in to its account. */
export async function mayAddLogin(
	db: D1Database,
	sessionToken: string | undefined
): Promise<boolean> {
	const { impersonating, ageSeconds } = await readSignIn(db, sessionToken);
	const decision = await mayChangePassword({
		impersonating,
		passwordHash: null,
		currentPassword: '',
		sessionAgeSeconds: ageSeconds
	});
	return decision === 'ok';
}
