import { requireStill, SESSION_EXISTS } from '$lib/server/email-claim';
import { hashSessionToken } from '$lib/utils/db';
import { mergeAccounts } from '$lib/services/account-merge';
import {
	clearFailures,
	clientAddress,
	isThrottled,
	recordFailure
} from '$lib/server/login-throttle';
import { mayAddLogin } from '$lib/server/password-change';
import { readJsonObject } from '$lib/server/request-body';
import { verifyPassword } from '$lib/utils/passwords';
import { getUserAuthState } from '$lib/utils/user-auth-state';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

interface MergeUserRecord {
	id: string;
	email: string;
	name: string | null;
	github_login: string | null;
	github_avatar_url: string | null;
	is_admin: number;
	password_hash: string | null;
}

export const POST: RequestHandler = async ({ cookies, locals, platform, request }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	if (!platform?.env?.DB) {
		throw error(500, 'Database not available');
	}

	// Merging brings the other account's password and providers into this one.
	if (!(await mayAddLogin(platform.env.DB, cookies.get('session')))) {
		throw error(403, 'Sign out, sign in again, and then merge the account.');
	}

	const body = await readJsonObject(request);
	const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
	const password = typeof body.password === 'string' ? body.password : '';

	if (!email || !password) {
		throw error(400, 'Email and password are required to merge an account.');
	}

	// This checks another account's password, so it shares the sign-in brake.
	const kv = platform.env.KV;
	const ip = clientAddress(request);
	if (await isThrottled(kv, ip, email)) {
		throw error(429, 'Too many attempts. Try again in a few minutes.');
	}

	const sourceUser = await platform.env.DB.prepare(
		`SELECT u.id, u.email, u.name, u.github_login, u.github_avatar_url, u.is_admin, u.password_hash
		 FROM users u
		 LEFT JOIN user_login_aliases ula ON ula.user_id = u.id
		 WHERE lower(u.email) = lower(?) OR lower(ula.email) = lower(?)
		 LIMIT 1`
	)
		.bind(email, email)
		.first<MergeUserRecord>();

	if (!sourceUser?.password_hash) {
		await recordFailure(kv, ip, email);
		throw error(401, 'Invalid email or password.');
	}

	if (sourceUser.id === locals.user.id) {
		throw error(400, 'You are already signed in to that account.');
	}

	const isValidPassword = await verifyPassword(password, sourceUser.password_hash);
	if (!isValidPassword) {
		await recordFailure(kv, ip, email);
		throw error(401, 'Invalid email or password.');
	}

	await clearFailures(kv, ip, email);

	// Fails as a whole if, while the other password was being checked, this session ended or that
	// password was removed: either means the account it belonged to has been claimed.
	const sessionId = await hashSessionToken(cookies.get('session')!);
	await mergeAccounts(platform.env.DB as any, sourceUser.id, locals.user.id, [
		requireStill(platform.env.DB, SESSION_EXISTS, sessionId, locals.user.id) as never,
		requireStill(
			platform.env.DB,
			'SELECT 1 FROM users WHERE id = ? AND password_hash = ?',
			sourceUser.id,
			sourceUser.password_hash
		) as never
	]);

	const authState = await getUserAuthState(
		platform.env.DB as any,
		locals.user.id,
		locals.user.email
	);

	return json({ success: true, message: 'Account merged successfully.', ...authState });
};
