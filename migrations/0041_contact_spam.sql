-- Contact messages can be marked as spam by an admin. Spam is hidden from the
-- default inbox and counts, and stays recoverable (mark as not spam).
ALTER TABLE contact_form_submissions ADD COLUMN is_spam INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_contact_form_submissions_spam ON contact_form_submissions(is_spam);
