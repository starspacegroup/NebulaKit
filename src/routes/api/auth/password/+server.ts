import {
	clearFailures,
	clientAddress,
	isThrottled,
	recordFailure
} from '$lib/server/login-throttle';
import { readJsonObject } from '$lib/server/request-body';
import { hashSessionToken } from '$lib/utils/db';
import { hashPassword, validatePassword, verifyPassword } from '$lib/utils/passwords';
import { getUserAuthState } from '$lib/utils/user-auth-state';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies, locals, platform, request }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	// An admin acting as somebody else must not leave that person with a password the admin knows.
	if (locals.user.impersonator) {
		throw error(403, 'You cannot change a password while acting as another user.');
	}

	if (!platform?.env?.DB) {
		throw error(500, 'Database not available');
	}
	const db = platform.env.DB;

	const body = await readJsonObject(request);
	const password = typeof body.password === 'string' ? body.password : '';
	const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
	const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';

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

	const existing = await db
		.prepare('SELECT password_hash FROM users WHERE id = ?')
		.bind(locals.user.id)
		.first<{ password_hash: string | null }>();

	// Replacing a password takes the old one: a borrowed session must not become the account.
	// A first password (an account made with GitHub, Discord or Google) has nothing to check.
	if (existing?.password_hash) {
		if (!currentPassword) {
			throw error(400, 'Enter your current password.');
		}

		// The same brake, and the same counters, as sign-in (src/lib/server/login-throttle.ts).
		const ip = clientAddress(request);
		if (await isThrottled(platform.env.KV, ip, locals.user.email)) {
			throw error(429, 'Too many attempts. Try again in a few minutes.');
		}
		if (!(await verifyPassword(currentPassword, existing.password_hash))) {
			await recordFailure(platform.env.KV, ip, locals.user.email);
			throw error(403, 'Your current password is not correct.');
		}
		await clearFailures(platform.env.KV, ip, locals.user.email);
	}

	const passwordHash = await hashPassword(password);
	const update = db
		.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
		.bind(passwordHash, locals.user.id);

	if (existing?.password_hash) {
		// Sign out every other device in the same transaction; this one stays signed in.
		const currentSessionId = await hashSessionToken(cookies.get('session') ?? '');
		await db.batch([
			update,
			db
				.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
				.bind(locals.user.id, currentSessionId)
		]);
	} else {
		await update.run();
	}

	const authState = await getUserAuthState(db as any, locals.user.id, locals.user.email);

	return json({
		success: true,
		message: existing?.password_hash
			? 'Password updated. Your other devices are signed out.'
			: 'Password updated.',
		...authState
	});
};
