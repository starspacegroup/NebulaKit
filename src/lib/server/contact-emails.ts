/**
 * The email a contact-form message triggers: the owner hears of it at once.
 * Never throws; a failed email never fails the message that caused it.
 *
 * Goes to `CONTACT_NOTIFY_EMAIL` (unset = nothing is sent), with the sender in
 * Reply-To so answering the email answers the visitor. Once-only per message
 * through the `email_log` claim (template + related id), so a retried request
 * cannot mail the owner twice.
 */
import { notice } from '$lib/emails/templates';
import { sendEmailAfterResponse, type SendResult } from '$lib/server/email';
import type { ContactFormSubmission } from '$lib/types';

/** One line, no control characters: a name must not be able to bend the subject. */
export function oneLine(value: string): string {
	return value.replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function sendContactNotice(
	platform: App.Platform | undefined,
	submission: ContactFormSubmission
): Promise<SendResult> {
	const owner = platform?.env?.CONTACT_NOTIFY_EMAIL?.trim();
	if (!owner) return Promise.resolve({ ok: false, reason: 'no-recipient' });
	const name = oneLine(submission.name);
	const rendered = notice({
		subject: `New message from ${name}`,
		heading: 'New contact message',
		paragraphs: [
			`From: ${name} <${oneLine(submission.email)}>`,
			submission.message,
			'Reply to this email to answer them.'
		]
	});
	return sendEmailAfterResponse(platform, {
		to: owner,
		...rendered,
		template: 'contact-owner-notice',
		relatedType: 'contact',
		relatedId: submission.id,
		replyTo: submission.email
	});
}
