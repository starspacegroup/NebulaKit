/**
 * The owner hears of each new signup: an email to `CONTACT_NOTIFY_EMAIL` (unset = nothing is sent).
 * Never throws; a failed email never fails the signup. The address is shown in full to the owner
 * only, never logged. Once per address through the `email_log` claim.
 */
import { notice } from '$lib/emails/templates';
import { oneLine } from '$lib/server/contact-emails';
import { sendEmailAfterResponse, type SendResult } from '$lib/server/email';
import type { SignupInput } from '$lib/server/subscribers';

export function sendSubscriberNotice(
	platform: App.Platform | undefined,
	signup: SignupInput
): Promise<SendResult> {
	const owner = platform?.env?.CONTACT_NOTIFY_EMAIL?.trim();
	if (!owner) return Promise.resolve({ ok: false, reason: 'no-recipient' });
	const who = oneLine(signup.name ? `${signup.name} <${signup.email}>` : signup.email);
	const rendered = notice({
		subject: 'New email signup',
		heading: 'New email signup',
		paragraphs: [
			who,
			signup.source ? `From the page ${oneLine(signup.source)}.` : 'Source unknown.'
		]
	});
	return sendEmailAfterResponse(platform, {
		to: owner,
		...rendered,
		template: 'subscriber-owner-notice',
		relatedType: 'subscriber',
		relatedId: signup.email
	});
}
