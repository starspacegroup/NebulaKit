# Sign-up and sign-in access

Two optional controls, **open by default** so existing installs do not change.

| Control                                        | Default     | Effect                                                       |
| ---------------------------------------------- | ----------- | ------------------------------------------------------------ |
| `ALLOW_SIGNUPS` (`false` / `0` / `no` / `off`) | open        | refuses to create any new account (password and OAuth)       |
| `LOGIN_ALLOWLIST` (emails)                     | empty = all | only those addresses, plus the owner, may open a new session |

The owner passes both gates, so turning one on cannot lock the person who did it out, and the first
owner can still be created on a closed site. Existing sessions are never touched: `authHandler`
does not consult the gate.

Source of truth, in order: the `ALLOW_SIGNUPS` / `LOGIN_ALLOWLIST` environment variable (pins the
policy; the admin form turns read-only), then the `site_settings` keys `access_allow_signups` and
`access_login_allowlist` (edited at `/admin/settings`, owner only, audited as `settings.access_gate`
without the list), then open. An unreadable setting reads as open.

Enforcement: `POST /api/auth/signup`, `POST /api/auth/login`, the GitHub and Discord callbacks
(account creation) and `finalizeOAuthLogin` (every OAuth sign-in). Linking a provider to a live
session is not gated. A new OAuth user on an allowlisted site whose address is not listed is created
(if signups are open) but cannot sign in.

The rule is a pure module, `src/lib/access/access-gate.ts`, with property tests in
`tests/unit/access-gate.test.ts`. The Atlas variant defaults closed; this one does not.
