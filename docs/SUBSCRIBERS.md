# Subscribers (email list)

Opt-in. `POST /api/subscribe` answers 404 until the owner turns on `subscribers_enabled` at `/admin/subscribers`.

- Table `subscribers` (migration `0061_subscribers.sql`): one row per address (case-insensitive), a secret `token`, `unsubscribed_at`.
- Form: `NewsletterSignup` with `endpoint="/api/subscribe"` and `source="/page"`; it posts `{ email, source, website }`. Without `endpoint` it behaves as before (fires `subscribe`).
- API: honeypot `website`, rate limit `SUBSCRIBE_LIMITS` (5 per 10 minutes, 30 per day per client address; fails open if D1 cannot count), the same `{ ok: true }` answer for a new or repeat address, owner email to `CONTACT_NOTIFY_EMAIL` once per new address.
- Leave: `/unsubscribe/<token>`. GET only asks (mail scanners fetch links); the button POSTs. The page is noindex, no-store, and shows a masked address.
- Admin: `/admin/subscribers` (permission `contact`). Names and addresses are masked; `GET /api/subscribers?format=csv` returns 403 until the owner turns PII reveal on, and then includes each unsubscribe link for a mail tool.
- Tests: `tests/unit/subscribers.test.ts`, `src/lib/modules/marketing/modules.test.ts`.
