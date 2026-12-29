/**
 * Validation for early-access signups. Pure. Deliberately permissive on the
 * email shape (one `@`, a dotted domain): deliverability is not a regex's job.
 */
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;
export const EMAIL_MAX_LENGTH = 254;

export type EmailValidationResult = { ok: true; value: string } | { ok: false; error: string };

export function validateEmail(raw: unknown): EmailValidationResult {
	const email = (typeof raw === 'string' ? raw : '').trim().toLowerCase();
	if (!email) return { ok: false, error: 'Please enter your email.' };
	if (email.length > EMAIL_MAX_LENGTH) return { ok: false, error: 'That email is too long.' };
	if (!EMAIL_PATTERN.test(email)) return { ok: false, error: 'Please enter a valid email.' };
	return { ok: true, value: email };
}

/**
 * One CSV cell. Spreadsheets run a cell that starts with = + - @ (or a tab or
 * carriage return) as a formula, and the values are typed by the person signing
 * up, so a leading apostrophe makes the cell read as text.
 */
export function csvCell(value: string | null | undefined): string {
	const s = String(value ?? '');
	return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
}
