# Early-access waitlist

Behind the coming-soon holding page (`docs/COMING_SOON.md`) a visitor can leave an email address.

- `POST /api/early-access` `{ email, company }`: public, on the gate allowlist. `company` is a hidden
  honeypot: a filled value returns a pretend success and stores nothing. Idempotent per address
  (case-insensitive unique index, migration `0040`). Rate limited by `EARLY_ACCESS_LIMITS`
  (own scopes). **No session is created and no account is made.**
- `GET /api/early-access` and `/admin/early-access`: the `contact` permission. Addresses are masked
  with `maskEmail` unless the user may reveal PII and has reveal on.
- `GET /api/early-access?format=csv`: follows the same rule. The source app (CustomPerfections)
  found the CSV was a side door past the mask; here the CSV is refused (403) while the list would be
  masked, so a file never carries more than the screen. Cells that start with `= + - @` are
  prefixed with an apostrophe against spreadsheet formula injection.

Not included: the source app's OAuth sign-ups (Discord, Google, Facebook) and welcome email. The
template's OAuth transactions are typed to sign-in and link intents bound to users and sessions; a
waitlist intent that creates neither is a separate change.
