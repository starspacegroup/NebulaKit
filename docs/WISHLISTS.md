# Wishlists

A signed-in user keeps lists of products and shares each one by a link. Anyone with the link sees
what the owner wants (product, size, colour, a note, how many) and buys it as a gift. The gift
ships to the owner's address, and **the buyer never sees that address or anything else the owner
did not choose to share**. The design is in `planning/WISHLISTS.md` in the NebulaKit planning repo;
this file says what is built.

## What a user does

| Where                      | What                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| `/wishlists`               | Their lists; make a new one.                                                                    |
| `/wishlists/[id]`          | Share link (copy, stop sharing), address, name and country shown to buyers, surprise mode, items. |
| `/cart`                    | "Save this cart as a wishlist".                                                                 |
| `/wishlists`               | "Make a wishlist from this order" for each of their recent paid orders (verified email only).   |
| `/shop/[slug]`             | "Add to a wishlist", with size and colour.                                                      |
| `/w/[token]` (anyone)      | The shared list; pick items and quantities, enter an email, a name (or anonymous) and a message. |

In the list manager an item can be added from a menu or by pasting a link to a product page of this
shop (`/shop/blue-tee`, with or without the site name in front); the server looks the slug up in its
own catalog, so a link to anything else is refused.

An item carries `options` (`{"Size":"M","Color":"Black"}`, up to 8 short text pairs), a note, a
quantity wanted and a priority. The options are copied to the order line, so the order can be
fulfilled and the receipt shows them.

## What a buyer can and cannot see

A buyer sees: the list title and note, the name the owner typed for this list (nothing if they
typed none), the country (only if the owner switched that on), each item, and how many are still
wanted. A buyer never sees: the address, the owner's account name, email or id, who else bought, or
the tracking reference.

How that is kept, in order of importance:

1. **The buyer sends no address.** `POST /api/gifts/[token]/checkout` takes `email`, `items`,
   `fromName`, `message`. The server opens the owner's address itself (`src/lib/server/gift-checkout.ts`).
2. **One protected copy.** The address is stored sealed (AES-GCM, `ENCRYPTION_KEY`, purpose
   `wishlist-address`, bound to its record id) in `wishlist_addresses`. A gift order copies it to
   `commerce_orders.shipping_address`, the column the admin pages and Printful already treat as
   PII. Nothing else holds it. Buyer-facing outputs are built field by field, never from a row.
3. **Stripe gets none of it.** The hosted Checkout request has no shipping fields. The Stripe
   receipt cannot print what Stripe never had.
4. **Emails.** The buyer's receipt never prints an address. The buyer's shipped notice for a gift
   carries no tracking reference, because a carrier's tracking page can show the destination
   town. The owner gets a "your gift is on its way" email with the reference, no prices, no item
   names, and the buyer's name only if the buyer gave one and surprise mode is off.
5. **The link is the credential.** `/w/[token]` is `noindex`, `Referrer-Policy: no-referrer`,
   `no-store`, in robots `Disallow`. A token is 24 random base64url characters. A wrong token, a
   private list and a list with no address give the same `404`.
6. **The owner decides.** The owner can set the list private at any time (the link stops working).

`tests/unit/gift-checkout.test.ts` states the rule as a property: for generated addresses full of
awkward characters, no part of the address appears in the checkout response, the Stripe request,
the public list, the status poll or any email a buyer gets, while it is on the order.

## Not oversold

Each list item says how many are wanted. A pending gift order holds its units for 30 minutes
(`HOLD_MINUTES`), a paid one keeps them for good, a cancelled one holds nothing. Claiming is one
guarded SQL statement per item, so two buyers racing for the last unit cannot both get it; the
loser's order is cancelled and they are asked to look again. The rule is proved in
`dafny/GiftCore.dfy` (never oversells, a paid order's units never lapse, a cancelled or lapsed
hold gives its units back) and compiled to `packages/commerce/src/generated/gift-core.js`. The SQL
that counts (`TAKEN_SQL`) is held to the same answer by a property test.

The hosted Stripe page is told to close after 30 minutes, so a buyer cannot pay after their hold
lapsed (to within the seconds between the order and the Stripe request).

## Surprise mode

On by default. The owner's own view shows no purchase counts and no buyers, so a gift stays a
surprise. The public list always shows what is still wanted, because buyers need it. The owner can
turn surprise mode off at any time to see counts and who gave what.

## API

All of these are session routes, not `/api/v1`. Writes must send JSON.

```yaml
# the signed-in user's, matched on user id in SQL (someone else's id is a 404)
GET/POST   /api/wishlists                      # POST accepts lines: [{productId, quantity, options}] to start from a cart, or fromOrderId to start from a past order
GET/PATCH/DELETE /api/wishlists/[id]
POST       /api/wishlists/[id]/items           # {productId} or {productLink}
PATCH/DELETE /api/wishlists/[id]/items/[itemId]
PUT        /api/wishlists/[id]/address         # {addressId: id | null}
GET/POST   /api/wishlist-addresses             # GET lists label + country only
GET/PUT/DELETE /api/wishlist-addresses/[id]    # GET opens the caller's own address for editing
# anyone with the link
GET        /api/gifts/[token]
POST       /api/gifts/[token]/checkout         # limited per client address, like /api/v1/checkout
```

Limits: 25 lists per user, 200 items per list, 10 addresses per user, quantity 1 to 99.

## Operating notes

- Digital gifts: a list whose items are all digital products needs no address. The order has no
  shipping address and nothing ships; the admin order page shows "Digital gift for" with the list
  owner's account email (masked unless PII is revealed), and marking the order shipped sends the
  owner the usual "a gift is on its way" email. A list with any physical item still needs an
  address. The shop has no download delivery, so staff deliver the file or key themselves.
- Past orders belong to a user only by email, since orders store the checkout email and no user id.
  So "make a wishlist from this order" lists orders only when the account's email is verified
  (`users.email_verified_at`), compares it case-insensitively, and skips gift orders and orders
  that are not paid. Another account cannot pull someone else's order by id (a 404).
- Agents: `/.well-known/agent-skills/buy-a-gift-from-a-wishlist/SKILL.md` describes the two public
  gift routes. It names no route that needs a session; the chat assistant has no tool calls to
  hang wishlist actions on, so a skill is the honest agent surface.
- Apply migration `0038_wishlists.sql`. It also adds `commerce_order_items.options`.
- Addresses need an encryption key. With none configured, one is generated into KV on the first
  save (`docs/ZERO_ENV_SETUP.md#secrets-at-rest`); set `ENCRYPTION_KEY` for production.
- Gifts pay through Stripe's hosted page (or wait for a manual payment). On-page card checkout is
  not used for gifts.
- The shop owner (and Printful, for print-on-demand lines) holds the address, because shipping
  needs it. This feature hides the address from the buyer, not from the shop that fulfils.
- Regional pricing for a gift follows the destination country as well as the buyer's.

## Not built yet

Importing items from other stores by URL (an item must be a product of this shop, because that is
what a buyer can pay for here), and automatic delivery of digital goods (the shop has none yet).
