import {
	clearFailures,
	clientAddress,
	isThrottled,
	recordFailure
} from '$lib/server/login-throttle';
import { mayChangePassword } from '$lib/server/password-change';
import { readJsonObject } from '$lib/server/request-body';
import { hashSessionToken } from '$lib/utils/db';
import { hashPassword, validatePassword } from '$lib/utils/passwords';
import { getUserAuthState } from '$lib/utils/user-auth-state';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies, locals, platform, request }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	if (!platform?.env?.DB) {
		throw error(500, 'Database not available');
	}

	const body = await readJsonObject(request);
	const password = typeof body.password === 'string' ? body.password : '';
	const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

	if (!password || !confirmPassword) {
		throw error(400, 'Password and confirmation are required.');
	}

	if (password !== confirmPassword) {
		throw error(400, 'Passwords do not match.');
	}

	const passwordValidationError = validatePassword(password);
	if (passwordValidationError) {
		throw error(400, passwordValidationError);
	}

	const db = platform.env.DB;
	const userId = locals.user.id;
	const sessionId = await hashSessionToken(cookies.get('session') ?? '');
	const account = await db
		.prepare('SELECT password_hash FROM users WHERE id = ?')
		.bind(userId)
		.first<{ password_hash: string | null }>();
	if (!account) {
		throw error(404, 'Account not found.');
	}
	const session = await db
		.prepare(
			`SELECT CAST(strftime('%s', 'now') AS INTEGER) - CAST(strftime('%s', created_at) AS INTEGER) AS age
			 FROM sessions WHERE id = ? AND user_id = ?`
		)
		.bind(sessionId, userId)
		.first<{ age: number | null }>();

	// The current password can be guessed here too, so it shares the sign-in brake.
	const kv = platform.env.KV;
	const ip = clientAddress(request);
	const throttleKey = `password-change:${userId}`;
	if (account.password_hash && (await isThrottled(kv, ip, throttleKey))) {
		throw error(429, 'Too many attempts. Try again in a few minutes.');
	}

	const decision = await mayChangePassword({
		impersonating: Boolean(locals.user.impersonator),
		passwordHash: account.password_hash ?? null,
		currentPassword: typeof body.currentPassword === 'string' ? body.currentPassword : '',
		sessionAgeSeconds: session?.age ?? null
	});
	if (decision === 'impersonating') {
		throw error(403, 'You cannot change the password while you are signed in as someone else.');
	}
	if (decision === 'wrong-password') {
		await recordFailure(kv, ip, throttleKey);
		throw error(403, 'The current password is not correct.');
	}
	if (decision === 'stale-sign-in') {
		throw error(403, 'Sign out, sign in again, and then set your password.');
	}
	await clearFailures(kv, ip, throttleKey);

	const passwordHash = await hashPassword(password);

	await db
		.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
		.bind(passwordHash, userId)
		.run();
	// Every other session of this account ends with the old password.
	await db
		.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
		.bind(userId, sessionId)
		.run();

	const authState = await getUserAuthState(
		platform.env.DB as any,
		locals.user.id,
		locals.user.email
	);

	return json({ success: true, message: 'Password updated.', ...authState });
};
