-- Google as a sign-in provider. SQLite cannot alter a CHECK, and oauth_transactions rows are
-- one-time and short-lived (10 minutes), so the table is rebuilt with 'google' allowed. Rows in
-- flight keep their values. oauth_accounts has no provider CHECK and needs nothing.
CREATE TABLE oauth_transactions_new (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK(provider IN ('github', 'discord', 'google')),
  intent TEXT NOT NULL CHECK(intent IN ('login', 'link')),
  user_id TEXT,
  session_id TEXT,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(
    (intent = 'login' AND user_id IS NULL AND session_id IS NULL)
    OR
    (intent = 'link' AND user_id IS NOT NULL AND session_id IS NOT NULL)
  )
);

INSERT INTO oauth_transactions_new (id, provider, intent, user_id, session_id, expires_at, consumed_at, created_at)
  SELECT id, provider, intent, user_id, session_id, expires_at, consumed_at, created_at FROM oauth_transactions;

DROP TABLE oauth_transactions;
ALTER TABLE oauth_transactions_new RENAME TO oauth_transactions;

CREATE INDEX IF NOT EXISTS idx_oauth_transactions_expires_at
  ON oauth_transactions(expires_at);
