# Security

What the template does to protect sign-in, stored secrets, payments and responses, and what an
operator has to set. Each item names the test that fails if it stops being true. Rules for agents are
in `AGENTS.md` ("Security Boundaries"); this page is the operator's view.

## Secrets you set (Worker secrets, never in KV or D1)

| Secret                                          | Purpose                                                                     | Pinned by                                                                          |
| ----------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `SESSION_SECRET`                                | Signs the OAuth state cookie. OAuth sign-in fails closed without it.        | `tests/unit/oauth-state-security.test.ts`                                          |
| `SETUP_SECRET`                                  | Bearer password for the first-time `/setup` call. Use a different value.    | `tests/unit/auth-security-routes.test.ts`                                          |
| `ENCRYPTION_KEY`, `ENCRYPTION_KEY_PREVIOUS`     | Encrypts AI keys and OAuth client secrets in KV; the old key while rotating | `tests/unit/secret-box.test.ts`, `secret-store.test.ts`, `secrets-at-rest.test.ts` |
| `CRON_SECRET`                                   | Bearer secret for `/api/cron/*`. Unset means 503, never an open endpoint.   | `tests/unit/scheduler-admin.test.ts`                                               |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`   | Payments. The pair must be from one mode (live or test).                    | `tests/unit/onpage-checkout.test.ts`                                               |
| `STRIPE_WEBHOOK_SECRET` and `_PREVIOUS`         | Signs webhooks. Unset means the webhook answers 503 and applies nothing.    | `tests/unit/stripe-webhook.test.ts`                                                |
| `ORCHESTRATOR_KEY_SHA256`                       | SHA-256 of the control room's API key, never the key.                       | `tests/unit/security-api-keys.test.ts`                                             |
| `GITHUB_CLIENT_SECRET`, `DISCORD_CLIENT_SECRET` | OAuth client secrets. Win over the KV copy.                                 | `tests/unit/secret-exposure-security.test.ts`                                      |

Generate each with `openssl rand -base64 32`, or `bun run generate:encryption-key` for the
encryption key. Set them with `bunx wrangler pages secret put NAME`; locally put them in
`.dev.vars`, which is never committed. `bun run setup:cf` provisions the resources.

**Rotating.**

- Encryption key: set the new key as `ENCRYPTION_KEY` and the old one as `ENCRYPTION_KEY_PREVIOUS`,
  deploy, open `/admin/ai-keys` and `/admin/auth-keys` once so every record is re-sealed, then remove
  `ENCRYPTION_KEY_PREVIOUS`.
- Stripe webhook secret: put the old value in `STRIPE_WEBHOOK_SECRET_PREVIOUS`, set the new one,
  deploy, and remove the old one when no event signed with it arrives.
- Stripe API keys: replace the secret and the publishable key together. A mixed pair is refused.
- `SESSION_SECRET`, `CRON_SECRET`, `SETUP_SECRET`: set a new value and deploy. Open OAuth attempts
  fail once; sessions are not affected.

## Sessions and sign-in

- **Sessions** are an opaque 256-bit token. D1 stores only its SHA-256 digest
  (`hashSessionToken` in `src/lib/utils/db.ts`), so a leaked `sessions` table gives no usable cookie.
  Identity and privileges are reloaded from D1 on every request; nothing in the cookie is trusted.
  Expired rows are removed daily by the `prune-audit` job. Pinned by
  `tests/unit/no-forgeable-cookie.test.ts`, `auth-session-server.test.ts`, `logout-security.test.ts`.
- **OAuth** attempts are one-time rows in `oauth_transactions`; the raw state lives in a signed
  cookie, D1 holds its digest, and the row is consumed after the provider answers. Account linking
  is bound to the signed-in session. On https the cookie is `__Host-oauth_state_<provider>`
  (Secure, `Path=/`, no Domain) and callbacks read only that name, so a sibling subdomain cannot
  toss in a valid cookie from its own sign-in; plain http (local dev) keeps `oauth_state_<provider>`.
  Pinned by `oauth-state-security.test.ts`, `oauth-state-host-prefix.test.ts`, `oauth-account.test.ts`,
  `oauth-finalization.test.ts`.
- **Owner** is decided by `GITHUB_OWNER_ID` (a number), never by a username that someone else could
  claim later. Pinned by `tests/unit/auth-hook-security.test.ts`.
- **Passwords** use PBKDF2 at 100,000 iterations, the most Workers allows. Pinned by
  `tests/unit/passwords.test.ts`.
- **Login throttle**: 8 failures per address and 64 per email in 15 minutes returns 429. The decision
  core is proved in `dafny/LoginThrottle.dfy`. Pinned by `tests/unit/login-throttle.test.ts`.
- **`?next=`** accepts a same-site path only. Pinned by `tests/unit/after-login.test.ts`.
- **Dev bypass**: `DEV_AUTH_BYPASS` works only on a local host. Pinned by
  `tests/unit/dev-auth-simulate.test.ts`.

## Payments

- Prices and totals come from the server's catalog, never from the request. Only the signed,
  deduplicated Stripe webhook marks an order paid. Pinned by `tests/unit/stripe-webhook.test.ts` and
  `onpage-checkout.test.ts`. Details and traps: `docs/CHECKOUT.md`.
- A transactional email is sent once per template and subject: a send first claims its slot in
  `email_log` (unique partial index, migration `0020`). Pinned by `tests/unit/email.test.ts`.

## Responses

- `src/lib/server/security-headers.ts` sets HSTS (no `includeSubDomains`, no `preload`), `nosniff`,
  `X-Frame-Options: SAMEORIGIN` and a referrer policy on every Worker response. Static files skip the
  Worker, so the root `_headers` repeats them. `tests/unit/security-headers.test.ts` keeps the two in
  step.
- `kit.csp` in `svelte.config.js` sets `object-src 'none'`, `base-uri 'self'`, `frame-ancestors
'self'` and the Stripe frames. `script-src` is left open on purpose: the allowlist depends on the
  analytics and embeds a site uses, so a site adds it once they are listed.
- `/.well-known/security.txt` is served when `SECURITY_CONTACT` is set. Pinned by
  `tests/unit/security-txt.test.ts`.

## Secrets at rest

AI provider keys (`ai_key:<id>.apiKey`) and OAuth client secrets (`auth_config:<provider>.clientSecret`)
are sealed with AES-256-GCM (`v1.<iv>.<ciphertext>`, one HKDF subkey per purpose, `purpose:record id`
as authenticated data) before they are written to KV. Admin pages and APIs return only whether a
secret exists and its last four characters. Read and write them only through `readRecordWithSecret`,
`sealRecordSecret` and `ensureRecordSealed` (`src/lib/server/secret-store.ts`). Without
`ENCRYPTION_KEY` a key is generated into KV (`encryption_key:auto`): values are never plaintext, but
the key sits beside them, so set `ENCRYPTION_KEY` in production. `/api/reset` must not delete
`encryption_key:auto`. Details: `docs/ZERO_ENV_SETUP.md`.

## Development

The dev server binds to `127.0.0.1`; the tunnel script connects over loopback. Run
`bun run audit:deps` for a dependency report; Dependabot opens weekly updates.
