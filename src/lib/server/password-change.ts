/**
 * Who may set the password of the signed-in account. An account that has a password must give it.
 * One that has none (provider sign-in only) must have signed in recently, so an old borrowed session
 * cannot add a password login. The rule is proved in dafny/AccountGuard.dfy.
 */
import { verifyPassword } from '$lib/utils/passwords';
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
