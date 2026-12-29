# Stream Deck keys for every NebulaKit site — plan

**Status:** plan, 2026-12-08. Requested by David: every app should have one unified way to publish and manage someone's Stream Deck, through Deck at least for now, maybe more later. NebulaKit is a Cloudflare site kit, so its part is the **remote** side. The whole design is in `~/_Projects/0B6OS/plans/stream-deck-publishing.md`. This file is the NebulaKit half. Nothing is built.

**The feature:** the owner (or any signed-in person) of a NebulaKit site can put that site's keys on their own Stream Deck. A key shows a number or a state ("3 new orders") and a press does one defined thing on the site ("approve", "publish the draft").

## Decisions already made

- **Deck is the target for now.** The key set format has no hardware in it, so a second surface can read it later.
- **The site never reaches into the person's machine.** Deck reaches out to the site.
- **A press can only call back to this site.** It cannot run a command on the machine.

## What a site provides

A site ships a key set the same way every site ships a feature: a file in the repo and a module flag.

```yaml
# src/lib/deck/keys.yaml
site: this-site # filled from the site config
title: Orders
pages:
  - id: orders
    keys:
      - id: new-orders
        label: New orders
        state: /api/deck/state/new-orders # GET, returns a count and a colour
        action: /api/deck/action/open-orders # POST, may be absent for a display-only key
        tier: read # read | confirm
```

- Each `state` and `action` is a route the site already guards. The routes live under `/api/deck/` so one rule can cover them.
- `tier: confirm` keys ask the person to hold the key. The site decides the tier. Deck may only make it stricter.

## Pairing

1. The signed-in person opens **Account → Stream Deck** and presses _Pair_. The site shows a short code, valid for 5 minutes, one use.
2. The person enters the code in Deck's Keys page. Deck trades it for a **pairing token** and stores it.
3. Deck opens an outbound connection to the site. The site never opens one toward the machine.

The Account page lists each pairing (device name, paired on, last seen) with a _Revoke_ button. Deck's Keys page lists the same pairing. Either side can cut it.

## The security rules

These follow the NebulaKit UI canon and the rules in `docs/AUDIT_LOG.md`.

1. **A token belongs to one person on one site.** It reads and presses only that person's keys. The routes check the person, not only the token.
2. **Owner-only keys stay owner-only.** A key for an admin action exists only in the key set of someone with the admin role, and the server checks the role on every press. Hiding the key is not the security.
3. **Every press is logged.** It goes in the audit log with the person, the key, the result and the device name.
4. **Rate limits.** State reads: at most one a second per key, per token. Presses: at most five a second per token. A burst gets a 429 and Deck backs off.
5. **No secrets in key state.** A state route returns a count, a label and a colour. It does not return personal data, because the label is drawn on a screen on a desk.
6. **Free-tier guard rails apply.** State routes are cheap reads and cache for one second. They count against the guard rails in `docs/FREE_TIER_GUARD_RAILS.md`.
7. **The pure core is proven.** "This token may press this key" is cross-user isolation. It is a small pure function written in Dafny and compiled to JS, the same pattern as `dafny/LoginThrottle.dfy`. The routes call it.

## The files

| file                              | what                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| `src/lib/deck/keys.yaml`          | the site's key set                                                                      |
| `src/lib/deck/permission.ts`      | wraps the Dafny core                                                                    |
| `dafny/DeckKeys.dfy`              | the proof: token, person, role, key                                                     |
| `src/routes/api/deck/**`          | state and action routes, pairing                                                        |
| `src/routes/account/stream-deck/` | pairing and the pairing list                                                            |
| `migrations/`                     | a `deck_pairings` table: id, user, token hash, device name, created, last seen, revoked |
| `docs/STREAM_DECK.md`             | the guide, when it is built                                                             |

Tokens are stored as hashes. The plain token exists only in Deck.

## How it is tested

- Property tests: a token never reads or presses another person's key; an admin key is refused to a non-admin even with a valid token; a revoked token is refused at once.
- The Dafny proof for the permission core.
- Playwright: pair, press, revoke, on a local dev server and a fake Deck.
- Rate-limit tests with a fake clock.

## Build order

1. Key set format and the `/api/deck/` route guard.
2. Pairing, the pairing table, the Account page.
3. The permission core in Dafny.
4. One real key: "new orders" or "unread messages", end to end with Deck.
5. A module flag so a site turns it on or off in the customize config.
6. A guide page, then roadmap entry moves from planned to done.

## Open questions

1. **Which keys ship by default?** A proposal: "unread messages" and "open the admin dashboard" for the owner, nothing for visitors.
2. **Do visitors get keys?** A shop customer could have an "order status" key. That needs a decision on whether we want customers to pair a Stream Deck at all.
3. **Real time.** Polling every few seconds is the plan. A pushed update over the open connection is better but costs a Durable Object per paired device. David's call on cost.
4. **More surfaces.** If a phone panel or another device comes later, pairing should name the surface, not only "Deck".
