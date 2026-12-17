-- Early-access waitlist: emails collected on the coming-soon holding page.
-- Opt-in by use: the table is empty and unused unless site mode is coming-soon.
-- Idempotence is the database's job: one row per address, case-insensitively.
CREATE TABLE IF NOT EXISTS early_access_signups (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  referer TEXT,
  user_agent TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_early_access_email ON early_access_signups(lower(email));
CREATE INDEX IF NOT EXISTS idx_early_access_created ON early_access_signups(created_at DESC);
