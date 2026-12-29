# Google sign-in (opt-in)

Off until configured. Add a Google OAuth client (type "Web application") with the redirect URI
`https://<your host>/api/auth/google/callback`, then either set `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET`, or add a provider "Google" on **/admin/settings** (Auth Keys; the secret is
sealed with `secret-box`, KV `auth_config:google`). The "Continue with Google" button appears on the
sign-in, sign-up and profile pages once both are present. Needs migration `0042` (the
`oauth_transactions` provider CHECK).

How it is built (the same as GitHub and Discord, not the cookie-CSRF shortcut some apps use):

- `GET /api/auth/google` stores a one-time state in D1 (`createOAuthTransaction`), bound to the
  session for the link flow, and sends the browser to Google (`openid email profile`).
- `GET /api/auth/google/callback` verifies the state transaction, exchanges the code, then atomically
  consumes the state BEFORE any account is touched, so a replay or a mismatched provider changes
  nothing. It reads `openidconnect.googleapis.com/v1/userinfo`, reconciles the account with
  `reconcileOAuthAccount` and ends in `finalizeOAuthLogin` (so the access gate and sign-in tracking
  apply).
- Identity rules (`src/lib/utils/google-identity.ts`, property-tested): an existing account is matched
  by email ONLY when Google reports `email_verified`; otherwise the new account gets
  `google_<sub>@google.local`. The picture is kept only if it is https on `googleusercontent.com`.
- Google never makes an owner. Ownership still comes from the configured GitHub owner link.

Not done: PKCE (a confidential client with a stored one-time state does not need it), and the dev
simulator does not offer Google. Guides' `oauth-flow.ts` could later fold the three callbacks into one
shared function; here the callback is its own file to keep the change reviewable.
