import { deleteSession } from '$lib/utils/db';
import { redirect } from '@sveltejs/kit';
import { logoutTarget } from '$lib/utils/logout-target';
import type { RequestHandler } from './$types';

// Revoke the session row so a copied cookie cannot be replayed after logout,
// then clear the cookie. Best-effort on the DB — a delete failure must not stop
// the user logging out.
async function endSession(
	cookies: Parameters<RequestHandler>[0]['cookies'],
	platform: App.Platform | undefined
): Promise<void> {
	const sessionId = cookies.get('session');
	if (sessionId && platform?.env?.DB) {
		try {
			await deleteSession(platform.env.DB, sessionId);
		} catch (error) {
			// Clearing the cookie below still logs the user out, but a failed
			// server-side revocation leaves a replayable row — worth a log line.
			console.error('Failed to revoke session during logout:', error);
		}
	}
	cookies.delete('session', { path: '/' });
}

// POST - Logout user. A `next` form field (the page the visitor was on) decides where they land:
// the same page if it is public, the login page with a way back if it is not (logout-target.ts).
export const POST: RequestHandler = async ({ cookies, platform, request }) => {
	await endSession(cookies, platform);
	let next: string | null = null;
	try {
		const form = await request?.formData();
		const value = form?.get('next');
		next = typeof value === 'string' ? value : null;
	} catch {
		// No form body: the plain redirect.
	}
	throw redirect(302, logoutTarget(next));
};

// GET - Logout user (for convenience)
export const GET: RequestHandler = async ({ cookies, platform, url }) => {
	await endSession(cookies, platform);
	throw redirect(302, logoutTarget(url?.searchParams.get('next')));
};
