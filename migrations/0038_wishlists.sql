-- Wishlists: a signed-in user keeps lists of what they want and shares each by a link. Anyone with
-- the link can buy from it; the order ships to the list owner's address, which the buyer never
-- sees (docs/WISHLISTS.md).
--
-- The address is sealed with the site's encryption key (secret-box, purpose 'wishlist-address')
-- and lives only in wishlist_addresses. A gift order copies it into commerce_orders.shipping_address,
-- the column every admin and fulfilment path already treats as PII. Nothing a buyer can read is
-- built from either column.

CREATE TABLE IF NOT EXISTS wishlist_addresses (
	id TEXT PRIMARY KEY,
	owner_id TEXT NOT NULL,
	label TEXT NOT NULL DEFAULT '',
	-- v1.<iv>.<ciphertext>: the ShippingAddress JSON, sealed.
	sealed TEXT NOT NULL,
	-- Kept in the clear so a buyer's price can follow the destination country without opening the address.
	country TEXT NOT NULL,
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wishlist_addresses_owner ON wishlist_addresses(owner_id);

CREATE TABLE IF NOT EXISTS wishlists (
	id TEXT PRIMARY KEY,
	owner_id TEXT NOT NULL,
	title TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	-- The share link is /w/<share_token>: 24 random base64url characters.
	share_token TEXT NOT NULL UNIQUE,
	-- 'link' = anyone with the link; 'private' = nobody but the owner.
	visibility TEXT NOT NULL DEFAULT 'link' CHECK (visibility IN ('link', 'private')),
	address_id TEXT REFERENCES wishlist_addresses(id) ON DELETE SET NULL,
	-- What buyers see of the owner: a name the owner typed for this list, never the account's.
	display_name TEXT NOT NULL DEFAULT '',
	-- Opt-in extras for buyers. Both default to nothing.
	show_country INTEGER NOT NULL DEFAULT 0,
	-- Surprise: the owner's own view hides what was bought and by whom.
	surprise INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wishlists_owner ON wishlists(owner_id);

CREATE TABLE IF NOT EXISTS wishlist_items (
	id TEXT PRIMARY KEY,
	wishlist_id TEXT NOT NULL REFERENCES wishlists(id) ON DELETE CASCADE,
	product_id TEXT NOT NULL,
	quantity_wanted INTEGER NOT NULL DEFAULT 1 CHECK (quantity_wanted BETWEEN 1 AND 99),
	-- JSON object of choices the owner made: {"size":"M","color":"Black"}.
	options TEXT NOT NULL DEFAULT '{}',
	note TEXT NOT NULL DEFAULT '',
	-- 0 normal, 1 high.
	priority INTEGER NOT NULL DEFAULT 0 CHECK (priority IN (0, 1)),
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wishlist_items_list ON wishlist_items(wishlist_id);

-- One row per gift order. The order's own status says whether its units still count
-- (GiftCore.dfy): pending for 30 minutes, paid for good, cancelled never.
CREATE TABLE IF NOT EXISTS wishlist_orders (
	order_id TEXT PRIMARY KEY REFERENCES commerce_orders(id) ON DELETE CASCADE,
	wishlist_id TEXT NOT NULL REFERENCES wishlists(id) ON DELETE CASCADE,
	-- What the buyer chose to tell the owner. NULL = anonymous.
	from_name TEXT,
	message TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_wishlist_orders_list ON wishlist_orders(wishlist_id);

CREATE TABLE IF NOT EXISTS wishlist_claims (
	order_id TEXT NOT NULL REFERENCES commerce_orders(id) ON DELETE CASCADE,
	item_id TEXT NOT NULL REFERENCES wishlist_items(id) ON DELETE CASCADE,
	quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
	PRIMARY KEY (order_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_wishlist_claims_item ON wishlist_claims(item_id);

-- The choices on a line (size, colour) travel to the order so it can be fulfilled.
ALTER TABLE commerce_order_items ADD COLUMN options TEXT NOT NULL DEFAULT '{}';
