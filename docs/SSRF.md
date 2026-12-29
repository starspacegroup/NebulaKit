# Fetching a URL somebody else wrote

`src/lib/server/ssrf.ts` is the one way to `fetch` an address that comes from a person, a stored
setting, a webhook configuration or a page being previewed. A bare `fetch(userUrl)` lets that
person reach the Worker's network, a loopback service or a cloud metadata address.

- `isPrivateHost(hostname)`: pure. True for loopback, private, link-local, CGNAT, reserved and
  multicast IPv4/IPv6; IPv4-mapped, 6to4 and NAT64 forms that hide a private IPv4; the old
  `inet_aton` spellings (`2130706433`, `0x7f.1`, `0177.0.0.1`); `localhost`; `.local`, `.internal`,
  `.lan` and similar names; any one-label name; and an empty or unparseable host.
- `assertPublicUrl(raw)`: http(s) only, no credentials, no port below 1024 except 80 and 443, no
  private host. Throws `SsrfError`.
- `safeFetch(raw, init, options)`: follows redirects by hand and checks every hop, drops
  `Authorization` and `Cookie` when a hop changes origin, always has a timeout (10 s for the whole
  call), and gives up after 3 redirects.
- Optional DNS check: pass `resolve: dohResolve()` and `safeFetch` also looks the name up over
  DNS-over-HTTPS and refuses a public-looking name that points at a private address. A failed lookup
  is refused (fail closed). A Worker cannot hook DNS at connect time, so DNS rebinding is a residual
  risk; Cloudflare's runtime does not connect to private addresses itself.

As of 2026-12-17 the template itself fetches no user-supplied URL (OAuth, Stripe, Resend, Google,
archive.org and the timestamp authority are fixed hosts). The first feature that does (link
previews, outgoing webhooks, a configurable status-check target) must go through `safeFetch`.
Tests: `tests/unit/ssrf.test.ts` (examples plus fast-check properties).
