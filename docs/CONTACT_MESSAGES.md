# Contact messages

- `CONTACT_NOTIFY_EMAIL` (optional env var): where a new message is emailed. Sent by
  `src/lib/server/contact-emails.ts` through `sendEmailAfterResponse`, so it needs `RESEND_API_KEY` and
  `EMAIL_FROM` like every email, never blocks or fails the form, and is once-only per message
  (`email_log` claim on `contact-owner-notice` + the submission id). Name and address are flattened
  to one line so a visitor cannot bend the subject.
- Spam (migration `0041`): `is_spam` on `contact_form_submissions`. The inbox, its counts and the
  unresolved filter hide spam; `/admin/contact-form-submissions?spam=1` lists it. Marking spam also
  resolves the message; "Not spam" restores it to the inbox only (it stays resolved). Audited as
  `contact.spam` and `contact.not_spam`.
