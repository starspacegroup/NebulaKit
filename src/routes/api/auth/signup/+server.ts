import { assertSignupAllowed } from '$lib/server/access-gate';
import { clientAddress } from '$lib/server/login-throttle';
import { hitLimits, SIGNUP_LIMITS } from '$lib/server/request-limit';
import { readJsonObject } from '$lib/server/request-body';
import { trackSignIn } from '$lib/server/sign-ins';
import { createAuthSession, deleteSession } from '$lib/utils/db';
import { hashPassword, validatePassword } from '$lib/utils/passwords';
import { buildSessionCookieHeader, createSessionUser, justSignedIn } from '$lib/utils/session';
import { publicSignInEnabled } from '$lib/public-sign-in';
import { site } from '$lib/site.config';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

interface ExistingUser {
	id: string;
}

export const POST: RequestHandler = async ({ platform, request, url }) => {
	if (!publicSignInEnabled(site)) throw error(404, 'Not found');

	if (!platform?.env?.DB) {
		throw error(500, 'Database not available');
	}

	const body = await readJsonObject(request);
	const name = typeof body.name === 'string' ? body.name.trim() : '';
	const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
	const password = typeof body.password === 'string' ? body.password : '';
	const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

	if (!name || !email || !password || !confirmPassword) {
		throw error(400, 'Name, email, password, and confirmation are required.');
	}

	if (password !== confirmPassword) {
		throw error(400, 'Passwords do not match.');
	}

	const passwordValidationError = validatePassword(password);
	if (passwordValidationError) {
		throw error(400, passwordValidationError);
	}

	await assertSignupAllowed(platform, { email, isOwner: false });

	// A brake on bulk sign-ups, before the costly hash (src/lib/server/request-limit.ts).
	const limit = await hitLimits(platform.env.DB, SIGNUP_LIMITS, clientAddress(request));
	if (!limit.allowed) {
		throw error(429, 'Too many sign-ups from this address. Try again later.');
	}

	const existingUser = await platform.env.DB.prepare(
		`SELECT u.id
		 FROM users u
		 LEFT JOIN user_login_aliases ula ON ula.user_id = u.id
		 WHERE lower(u.email) = lower(?) OR lower(ula.email) = lower(?)
		 LIMIT 1`
	)
		.bind(email, email)
		.first<ExistingUser>();

	if (existingUser) {
		throw error(409, 'An account with that email already exists.');
	}

	const userId = crypto.randomUUID();
	const passwordHash = await hashPassword(password);

	await platform.env.DB.prepare(
		`INSERT INTO users (id, email, name, password_hash, created_at, updated_at)
		 VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
	)
		.bind(userId, email, name, passwordHash)
		.run();

	const sessionUser = createSessionUser({
		id: userId,
		email,
		name,
		github_login: null,
		github_avatar_url: null,
		is_admin: 0,
		isOwner: false
	});

	const sessionId = await createAuthSession(platform.env.DB, justSignedIn(sessionUser));
	// The address owner can claim it between the two writes above.
	const after = await platform.env.DB.prepare(
		'SELECT 1 AS changed FROM users u WHERE u.id = ? AND u.password_hash IS NOT ?'
	)
		.bind(userId, passwordHash)
		.first<{ changed?: number }>();
	if (after?.changed) {
		await deleteSession(platform.env.DB, sessionId);
		throw error(409, 'An account with that email already exists.');
	}
	await trackSignIn(platform, request, { method: 'signup', success: true, userId });

	return json(
		{ success: true, redirectTo: '/' },
		{
			status: 201,
			headers: {
				'Set-Cookie': buildSessionCookieHeader(sessionId, url)
			}
		}
	);
};
