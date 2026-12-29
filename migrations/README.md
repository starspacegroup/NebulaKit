# Database Migrations

This project uses **Cloudflare D1 migrations** with automatic tracking. D1 records which migrations have been applied in a `d1_migrations` table so they are never re-run.

> **Apps made from this template** number their own migrations from `1000` (`1000_orders_extra.sql`),
> so a template release can never take a number the app already used. `check:migrations` accepts any
> four-digit number and rejects a number used twice. Keep the app's code in named folders too (see
> `AGENTS.md`, "Routing And Downstream Rules").

## CRITICAL RULES FOR AI ASSISTANTS / LLMs

> **NEVER modify a migration file that has already been applied in production.**
>
> Applied migrations are immutable. If you need to change the schema, create a NEW migration file with the next sequence number. D1 records applied migrations by filename; editing an old file does not replay it in environments where that filename is already recorded, so schemas silently diverge.

### How to tell if a migration is "applied"

- Any migration file already committed to `main` should be treated as applied in production.
- Run `bun run db:migrate:list` to see which migrations have been applied.
- When in doubt, assume it has been applied and create a new migration instead.

### What you MUST do

1. **Create a new file** with the next sequential number: `NNNN_description.sql`
2. **Use `ALTER TABLE`** for existing tables; use `CREATE TABLE` only for genuinely new tables
3. **Use `IF NOT EXISTS` / `IF EXISTS`** guards where appropriate
4. **Keep migrations small and focused** - one logical change per file

### What you MUST NOT do

- Edit or delete any existing migration file (e.g., `0001_initial_schema.sql`)
- Reorder or renumber migration files
- Combine multiple migrations into one
- Add `DROP TABLE` without explicit user confirmation
- Modify the `d1_migrations` tracking table

## File Naming Convention

```
NNNN_short_description.sql
```

- `NNNN` = zero-padded sequence number (0001, 0002, 0003, ...)
- `short_description` = lowercase snake_case description of the change
- Examples:
  - `0012_add_user_preferences.sql`
  - `0013_add_index_on_email.sql`

## Commands

```bash
# Apply all pending migrations to remote D1
bun run db:migrate

# Apply all pending migrations to local D1
bun run db:migrate:local

# List migrations and their status (applied / pending)
bun run db:migrate:list
```

## How It Works

Cloudflare D1's built-in migration system:

1. Reads all `.sql` files from the `migrations/` directory
2. Sorts them by filename (sequential numbering)
3. Checks the `d1_migrations` table to see which have already been applied
4. Applies only the pending migrations in order
5. Records each successful migration in `d1_migrations`

Migrations that have already run are **skipped automatically** - they will never execute twice.

## Creating a New Migration

1. Find the highest existing migration number
2. Create a new file with the next number: `migrations/NNNN_your_change.sql`
3. Write your SQL (ALTER TABLE, CREATE TABLE, CREATE INDEX, etc.)
4. Test locally: `bun run db:migrate:local`
5. Verify: `bun run db:migrate:list`
6. Commit and deploy

## Current Migrations

| File                                    | Description                                                                         |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| `0001_initial_schema.sql`               | Base tables: users, sessions, oauth_accounts, chat_messages, indexes                |
| `0002_cms_tables.sql`                   | CMS content types, items, tags, relationships, and indexes                          |
| `0003_content_type_management.sql`      | System/user-managed content-type distinction                                        |
| `0004_user_login_aliases.sql`           | Login aliases and lookup indexes                                                    |
| `0005_command_palette_visibility.sql`   | Per-content-item command-palette visibility                                         |
| `0006_contact_form_submissions.sql`     | Contact submission inbox and resolution state                                       |
| `0007_page_view_stats.sql`              | Page-view aggregate counters: daily, hourly, referrer, country, audience dimensions |
| `0008_platform_usage.sql`               | Daily billable-request counters for the Cloudflare plan-limit meter                 |
| `0009_user_can_view_stats.sql`          | `users.can_view_stats` — per-admin grant for the Stats section                      |
| `0010_content_item_timestamp_proof.sql` | RFC 3161 timestamp proofs and Wayback snapshots for CMS content items               |
| `0011_oauth_transactions.sql`           | One-time, expiring OAuth login/link transactions with session binding               |
| `0012_minimize_oauth_tokens.sql`        | Remove legacy provider credentials; retain identity links only                      |
| `0013_session_payload.sql`              | `sessions.data` — server-side session payload behind the opaque session cookie      |
