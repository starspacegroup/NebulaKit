-- Email signups from the NewsletterSignup form (POST /api/subscribe).
--
-- People who gave an address to hear from the site, with no account. One row per
-- address, matched without regard to case. Unsubscribing keeps the row and sets
-- unsubscribed_at, so the address is not mailed again; signing up again clears it.
-- `token` is the secret in /unsubscribe/<token>: never listed in the admin, only
-- carried in the owner's CSV export.
--
-- Opt-in: /api/subscribe answers 404 until the owner turns on the
-- `subscribers_enabled` site setting at /admin/subscribers.

CREATE TABLE IF NOT EXISTS subscribers (
	id TEXT PRIMARY KEY,
	email TEXT NOT NULL UNIQUE COLLATE NOCASE,
	name TEXT,
	-- The path of the page the form was on.
	source TEXT,
	token TEXT NOT NULL UNIQUE,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
	unsubscribed_at TEXT
);

CREATE INDEX IF NOT EXISTS subscribers_created ON subscribers (created_at);
