/**
 * The profile address, only if GitHub lists it as verified. `emails` is the reply of
 * GET /user/emails; anything unexpected there counts as not verified.
 */
export function confirmedGitHubEmail(profileEmail: string, emails: unknown): string | null {
	const address = profileEmail.trim().toLowerCase();
	const listed =
		Array.isArray(emails) &&
		emails.some(
			(entry) =>
				entry?.verified === true &&
				typeof entry.email === 'string' &&
				entry.email.toLowerCase() === address
		);
	return listed ? address : null;
}
