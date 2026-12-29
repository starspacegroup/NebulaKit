/**
 * Wishlists (docs/WISHLISTS.md). A signed-in user keeps lists of products, shares each by a link,
 * and anyone with the link can buy from it. The order ships to the owner's saved address, which
 * the buyer never sees.
 *
 * Where the privacy rule is kept:
 * - The address is sealed by the caller before it reaches this file (`sealed`), and only
 *   `giftTarget` hands it back, for the checkout route to open and copy onto the order.
 * - Every other read here returns a purpose-built shape. `PublicWishlist` has no owner id, no
 *   address id, no address and no sealed text; `OwnerWishlist` has the owner's own choices.
 *   Nothing spreads a database row into a response.
 * - Whether the owner sees who bought what is the list's `surprise` flag, applied in `ownerView`,
 *   so a route cannot forget it.
 */
import type { D1Database } from '@cloudflare/workers-types';
import { cleanOptions, type CartLine } from './cart';
import { HOLD_MINUTES, remainingUnits } from './gift-core';
import { CommerceConflictError } from './store';
import { getProduct } from './store';
import { isEmail } from './validation';

type Row = Record<string, unknown>;

export const MAX_WISHLISTS_PER_USER = 25;
export const MAX_ITEMS_PER_WISHLIST = 200;
export const MAX_ITEM_QUANTITY = 99;

export class WishlistError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}

/** The units a claim counts for right now: GiftCore.Counted, in SQL. */
export const TAKEN_SQL = `(SELECT COALESCE(SUM(c.quantity), 0) FROM wishlist_claims c
	JOIN commerce_orders o ON o.id = c.order_id
	WHERE c.item_id = i.id AND (
		o.status IN ('paid', 'fulfilling', 'shipped', 'delivered')
		OR (o.status = 'pending' AND o.created_at > datetime('now', '-${HOLD_MINUTES} minutes'))
	))`;

// ---- shapes ----------------------------------------------------------------------------------

export interface WishlistProductView {
	id: string;
	slug: string;
	name: string;
	imageUrl: string | null;
	priceCents: number;
	currency: string;
	type: string;
	available: boolean;
}

export interface PublicWishlistItem {
	id: string;
	product: WishlistProductView;
	options: Record<string, string>;
	note: string;
	priority: number;
	wanted: number;
	remaining: number;
}

/** What a buyer (anyone with the link) can see. No owner id, no address, nothing sealed. */
export interface PublicWishlist {
	title: string;
	note: string;
	/** The name the owner chose to show; null when they chose none. */
	ownerName: string | null;
	/** The country, only when the owner opted in. */
	country: string | null;
	/** Whether the owner can receive a gift at all (has an address). */
	canReceive: boolean;
	items: PublicWishlistItem[];
}

export interface OwnerWishlistItem extends PublicWishlistItem {
	/** Null in surprise mode. */
	purchased: number | null;
}

export interface OwnerGift {
	orderId: string;
	fromName: string | null;
	message: string;
	status: string;
	createdAt: string;
}

export interface OwnerWishlist {
	id: string;
	title: string;
	note: string;
	shareToken: string;
	visibility: 'link' | 'private';
	addressId: string | null;
	displayName: string;
	showCountry: boolean;
	surprise: boolean;
	items: OwnerWishlistItem[];
	/** Empty in surprise mode. */
	gifts: OwnerGift[];
	createdAt: string;
	updatedAt: string;
}

export interface WishlistSummary {
	id: string;
	title: string;
	shareToken: string;
	visibility: 'link' | 'private';
	itemCount: number;
	hasAddress: boolean;
	updatedAt: string;
}

export interface WishlistInput {
	title?: string;
	note?: string;
	displayName?: string;
	visibility?: 'link' | 'private';
	showCountry?: boolean;
	surprise?: boolean;
}

export interface WishlistItemInput {
	productId?: string;
	quantity?: number;
	options?: Record<string, string>;
	note?: string;
	priority?: number;
}

// ---- validation ------------------------------------------------------------------------------

function clip(value: unknown, max: number): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	return trimmed.length <= max ? trimmed : null;
}

export function validateWishlistInput(
	body: unknown,
	partial: boolean
): { ok: true; value: WishlistInput } | { ok: false; errors: string[] } {
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return { ok: false, errors: ['Body must be an object'] };
	}
	const b = body as Record<string, unknown>;
	const errors: string[] = [];
	const out: WishlistInput = {};
	if (b.title !== undefined || !partial) {
		const title = clip(b.title, 80);
		if (!title) errors.push('title is required (up to 80 characters)');
		else out.title = title;
	}
	for (const [key, max] of [
		['note', 500],
		['displayName', 60]
	] as const) {
		if (b[key] === undefined) continue;
		const value = clip(b[key], max);
		if (value === null) errors.push(`${key} must be text of up to ${max} characters`);
		else out[key] = value;
	}
	if (b.visibility !== undefined) {
		if (b.visibility === 'link' || b.visibility === 'private') out.visibility = b.visibility;
		else errors.push('visibility must be "link" or "private"');
	}
	for (const key of ['showCountry', 'surprise'] as const) {
		if (b[key] === undefined) continue;
		if (typeof b[key] === 'boolean') out[key] = b[key] as boolean;
		else errors.push(`${key} must be true or false`);
	}
	return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

/**
 * The product slug named by a pasted shop link: `https://shop.example/shop/blue-tee?ref=x`,
 * `/shop/blue-tee` or `shop/blue-tee`. Null when the text is not a link to one product page.
 * It only finds the slug; the caller looks it up in its own catalog, so a link to some other
 * site's `/shop/x` can at worst name a product that does not exist here.
 */
export function productSlugFromLink(text: unknown): string | null {
	if (typeof text !== 'string') return null;
	const raw = text.trim();
	if (!raw || raw.length > 500) return null;
	let path = raw;
	try {
		path = new URL(raw).pathname;
	} catch {
		path = raw.split(/[?#]/)[0];
	}
	const segments = path.split('/').filter(Boolean);
	const at = segments.indexOf('shop');
	if (at === -1 || segments.length !== at + 2) return null;
	let slug: string;
	try {
		slug = decodeURIComponent(segments[at + 1]);
	} catch {
		return null;
	}
	return /^[a-z0-9][a-z0-9-]{0,99}$/i.test(slug) ? slug : null;
}

export function validateItemInput(
	body: unknown,
	partial: boolean
): { ok: true; value: WishlistItemInput } | { ok: false; errors: string[] } {
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return { ok: false, errors: ['Body must be an object'] };
	}
	const b = body as Record<string, unknown>;
	const errors: string[] = [];
	const out: WishlistItemInput = {};
	if (!partial || b.productId !== undefined) {
		if (typeof b.productId === 'string' && b.productId) out.productId = b.productId;
		else errors.push('productId is required');
	}
	if (b.quantity !== undefined) {
		if (
			Number.isInteger(b.quantity) &&
			(b.quantity as number) >= 1 &&
			(b.quantity as number) <= MAX_ITEM_QUANTITY
		)
			out.quantity = b.quantity as number;
		else errors.push(`quantity must be a whole number from 1 to ${MAX_ITEM_QUANTITY}`);
	}
	if (b.options !== undefined) out.options = cleanOptions(b.options);
	if (b.note !== undefined) {
		const note = clip(b.note, 300);
		if (note === null) errors.push('note must be text of up to 300 characters');
		else out.note = note;
	}
	if (b.priority !== undefined) {
		if (b.priority === 0 || b.priority === 1) out.priority = b.priority;
		else errors.push('priority must be 0 or 1');
	}
	return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

export interface GiftCheckoutInput {
	email: string;
	items: Array<{ itemId: string; quantity: number }>;
	/** Null = anonymous. */
	fromName: string | null;
	message: string;
}

export function validateGiftCheckout(
	body: unknown
): { ok: true; value: GiftCheckoutInput } | { ok: false; errors: string[] } {
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return { ok: false, errors: ['Body must be an object'] };
	}
	const b = body as Record<string, unknown>;
	const errors: string[] = [];
	const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
	if (!isEmail(email)) errors.push('email is not a valid address');
	const items: GiftCheckoutInput['items'] = [];
	if (!Array.isArray(b.items) || b.items.length === 0) errors.push('items must list what to buy');
	else if (b.items.length > 50) errors.push('items has too many entries');
	else {
		const seen = new Set<string>();
		for (const entry of b.items as unknown[]) {
			const e = entry as Record<string, unknown> | null;
			if (
				!e ||
				typeof e.itemId !== 'string' ||
				!Number.isInteger(e.quantity) ||
				(e.quantity as number) < 1 ||
				(e.quantity as number) > MAX_ITEM_QUANTITY
			) {
				errors.push('each item needs an itemId and a quantity from 1 to 99');
				break;
			}
			if (seen.has(e.itemId)) {
				errors.push('an item is listed twice');
				break;
			}
			seen.add(e.itemId);
			items.push({ itemId: e.itemId, quantity: e.quantity as number });
		}
	}
	let fromName: string | null = null;
	if (b.fromName !== undefined && b.fromName !== null && b.fromName !== '') {
		const name = clip(b.fromName, 60);
		if (!name) errors.push('fromName must be text of up to 60 characters');
		else fromName = name;
	}
	let message = '';
	if (b.message !== undefined && b.message !== null) {
		const m = clip(b.message, 500);
		if (m === null) errors.push('message must be text of up to 500 characters');
		else message = m;
	}
	return errors.length
		? { ok: false, errors }
		: { ok: true, value: { email, items, fromName, message } };
}

// ---- tokens ----------------------------------------------------------------------------------

/** Cart lines from untrusted JSON: bad entries are dropped, nothing throws. */
export function parseCartLines(raw: unknown): CartLine[] {
	if (!Array.isArray(raw)) return [];
	const lines: CartLine[] = [];
	for (const entry of raw.slice(0, MAX_ITEMS_PER_WISHLIST)) {
		const e = entry as Record<string, unknown> | null;
		if (!e || typeof e.productId !== 'string' || !e.productId) continue;
		const quantity = Number.isInteger(e.quantity) ? (e.quantity as number) : 1;
		lines.push({
			productId: e.productId,
			quantity: Math.min(MAX_ITEM_QUANTITY, Math.max(1, quantity)),
			options: cleanOptions(e.options)
		});
	}
	return lines;
}

export const SHARE_TOKEN = /^[A-Za-z0-9_-]{24}$/;

/** 24 base64url characters from 18 random bytes: unguessable, and short enough to paste. */
export function newShareToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(18));
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---- addresses (sealed by the caller) --------------------------------------------------------

export interface AddressSummary {
	id: string;
	label: string;
	country: string;
}

export async function listAddresses(db: D1Database, ownerId: string): Promise<AddressSummary[]> {
	const { results } = await db
		.prepare(
			'SELECT id, label, country FROM wishlist_addresses WHERE owner_id = ? ORDER BY created_at'
		)
		.bind(ownerId)
		.all<Row>();
	return results.map((r) => ({
		id: r.id as string,
		label: r.label as string,
		country: r.country as string
	}));
}

export async function saveAddress(
	db: D1Database,
	ownerId: string,
	id: string,
	input: { label: string; sealed: string; country: string }
): Promise<void> {
	const count = await db
		.prepare('SELECT COUNT(*) AS n FROM wishlist_addresses WHERE owner_id = ?')
		.bind(ownerId)
		.first<Row>();
	if (Number(count?.n ?? 0) >= 10) throw new WishlistError(409, 'You can keep up to 10 addresses');
	await db
		.prepare(
			'INSERT INTO wishlist_addresses (id, owner_id, label, sealed, country) VALUES (?, ?, ?, ?, ?)'
		)
		.bind(id, ownerId, input.label, input.sealed, input.country)
		.run();
}

export async function replaceAddress(
	db: D1Database,
	ownerId: string,
	id: string,
	input: { label: string; sealed: string; country: string }
): Promise<boolean> {
	const result = await db
		.prepare(
			`UPDATE wishlist_addresses SET label = ?, sealed = ?, country = ?, updated_at = datetime('now')
			 WHERE id = ? AND owner_id = ?`
		)
		.bind(input.label, input.sealed, input.country, id, ownerId)
		.run();
	return (result.meta?.changes ?? 0) > 0;
}

export async function deleteAddress(db: D1Database, ownerId: string, id: string): Promise<boolean> {
	const result = await db
		.prepare('DELETE FROM wishlist_addresses WHERE id = ? AND owner_id = ?')
		.bind(id, ownerId)
		.run();
	return (result.meta?.changes ?? 0) > 0;
}

/** The sealed address of one of the owner's own addresses; null for anyone else's. */
export async function ownerSealedAddress(
	db: D1Database,
	ownerId: string,
	id: string
): Promise<string | null> {
	const row = await db
		.prepare('SELECT sealed FROM wishlist_addresses WHERE id = ? AND owner_id = ?')
		.bind(id, ownerId)
		.first<Row>();
	return row ? (row.sealed as string) : null;
}

// ---- owner: lists ----------------------------------------------------------------------------

export async function listWishlists(db: D1Database, ownerId: string): Promise<WishlistSummary[]> {
	const { results } = await db
		.prepare(
			`SELECT w.id, w.title, w.share_token, w.visibility, w.address_id, w.updated_at,
			        (SELECT COUNT(*) FROM wishlist_items i WHERE i.wishlist_id = w.id) AS item_count
			 FROM wishlists w WHERE w.owner_id = ? ORDER BY w.updated_at DESC, w.rowid DESC`
		)
		.bind(ownerId)
		.all<Row>();
	return results.map((r) => ({
		id: r.id as string,
		title: r.title as string,
		shareToken: r.share_token as string,
		visibility: r.visibility as 'link' | 'private',
		itemCount: Number(r.item_count),
		hasAddress: r.address_id !== null,
		updatedAt: r.updated_at as string
	}));
}

export async function createWishlist(
	db: D1Database,
	ownerId: string,
	input: WishlistInput,
	lines: CartLine[] = []
): Promise<string> {
	const count = await db
		.prepare('SELECT COUNT(*) AS n FROM wishlists WHERE owner_id = ?')
		.bind(ownerId)
		.first<Row>();
	if (Number(count?.n ?? 0) >= MAX_WISHLISTS_PER_USER) {
		throw new WishlistError(409, `You can keep up to ${MAX_WISHLISTS_PER_USER} wishlists`);
	}
	// A cart becomes a list: every line must be a real, active product, checked before anything is written.
	const wanted = new Map<string, { quantity: number; options: Record<string, string> }>();
	for (const line of lines.slice(0, MAX_ITEMS_PER_WISHLIST)) {
		const product = await getProduct(db, line.productId);
		if (!product || !product.active) continue;
		const options = cleanOptions(line.options);
		const key = `${product.id}|${JSON.stringify(options)}`;
		const have = wanted.get(key);
		wanted.set(key, {
			quantity: Math.min(MAX_ITEM_QUANTITY, (have?.quantity ?? 0) + Math.max(1, line.quantity | 0)),
			options
		});
	}
	const id = crypto.randomUUID();
	const statements = [
		db
			.prepare(
				`INSERT INTO wishlists (id, owner_id, title, note, share_token, visibility, display_name, show_country, surprise)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				id,
				ownerId,
				input.title ?? 'My wishlist',
				input.note ?? '',
				newShareToken(),
				input.visibility ?? 'link',
				input.displayName ?? '',
				input.showCountry ? 1 : 0,
				input.surprise === false ? 0 : 1
			)
	];
	for (const [key, entry] of wanted) {
		statements.push(
			db
				.prepare(
					`INSERT INTO wishlist_items (id, wishlist_id, product_id, quantity_wanted, options)
					 VALUES (?, ?, ?, ?, ?)`
				)
				.bind(
					crypto.randomUUID(),
					id,
					key.split('|')[0],
					entry.quantity,
					JSON.stringify(entry.options)
				)
		);
	}
	await db.batch(statements);
	return id;
}

export async function updateWishlist(
	db: D1Database,
	ownerId: string,
	id: string,
	input: WishlistInput
): Promise<boolean> {
	const sets: string[] = [];
	const values: unknown[] = [];
	const map: Array<[keyof WishlistInput, string, (v: never) => unknown]> = [
		['title', 'title', (v) => v],
		['note', 'note', (v) => v],
		['displayName', 'display_name', (v) => v],
		['visibility', 'visibility', (v) => v],
		['showCountry', 'show_country', (v: boolean) => (v ? 1 : 0)],
		['surprise', 'surprise', (v: boolean) => (v ? 1 : 0)]
	];
	for (const [key, column, convert] of map) {
		if (input[key] === undefined) continue;
		sets.push(`${column} = ?`);
		values.push(convert(input[key] as never));
	}
	if (!sets.length) return (await ownerOwns(db, ownerId, id)) ?? false;
	const result = await db
		.prepare(
			`UPDATE wishlists SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ? AND owner_id = ?`
		)
		.bind(...values, id, ownerId)
		.run();
	return (result.meta?.changes ?? 0) > 0;
}

async function ownerOwns(db: D1Database, ownerId: string, id: string): Promise<boolean> {
	const row = await db
		.prepare('SELECT 1 AS ok FROM wishlists WHERE id = ? AND owner_id = ?')
		.bind(id, ownerId)
		.first<Row>();
	return !!row;
}

export async function deleteWishlist(
	db: D1Database,
	ownerId: string,
	id: string
): Promise<boolean> {
	const result = await db
		.prepare('DELETE FROM wishlists WHERE id = ? AND owner_id = ?')
		.bind(id, ownerId)
		.run();
	return (result.meta?.changes ?? 0) > 0;
}

/** Point a list at one of the owner's own addresses (null clears it). */
export async function setWishlistAddress(
	db: D1Database,
	ownerId: string,
	id: string,
	addressId: string | null
): Promise<boolean> {
	if (addressId !== null) {
		const mine = await db
			.prepare('SELECT 1 AS ok FROM wishlist_addresses WHERE id = ? AND owner_id = ?')
			.bind(addressId, ownerId)
			.first<Row>();
		if (!mine) throw new WishlistError(404, 'Address not found');
	}
	const result = await db
		.prepare(
			`UPDATE wishlists SET address_id = ?, updated_at = datetime('now') WHERE id = ? AND owner_id = ?`
		)
		.bind(addressId, id, ownerId)
		.run();
	return (result.meta?.changes ?? 0) > 0;
}

// ---- owner: items ----------------------------------------------------------------------------

export async function addItem(
	db: D1Database,
	ownerId: string,
	wishlistId: string,
	input: WishlistItemInput
): Promise<string | null> {
	if (!(await ownerOwns(db, ownerId, wishlistId))) return null;
	const count = await db
		.prepare('SELECT COUNT(*) AS n FROM wishlist_items WHERE wishlist_id = ?')
		.bind(wishlistId)
		.first<Row>();
	if (Number(count?.n ?? 0) >= MAX_ITEMS_PER_WISHLIST) {
		throw new WishlistError(409, `A wishlist holds up to ${MAX_ITEMS_PER_WISHLIST} items`);
	}
	const product = await getProduct(db, input.productId as string);
	if (!product || !product.active) throw new WishlistError(404, 'Product not found');
	const id = crypto.randomUUID();
	await db
		.prepare(
			`INSERT INTO wishlist_items (id, wishlist_id, product_id, quantity_wanted, options, note, priority)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			id,
			wishlistId,
			product.id,
			input.quantity ?? 1,
			JSON.stringify(cleanOptions(input.options)),
			input.note ?? '',
			input.priority ?? 0
		)
		.run();
	await touch(db, wishlistId);
	return id;
}

async function touch(db: D1Database, wishlistId: string) {
	await db
		.prepare(`UPDATE wishlists SET updated_at = datetime('now') WHERE id = ?`)
		.bind(wishlistId)
		.run();
}

export async function updateItem(
	db: D1Database,
	ownerId: string,
	wishlistId: string,
	itemId: string,
	input: WishlistItemInput
): Promise<boolean> {
	const sets: string[] = [];
	const values: unknown[] = [];
	if (input.quantity !== undefined) {
		sets.push('quantity_wanted = ?');
		values.push(input.quantity);
	}
	if (input.options !== undefined) {
		sets.push('options = ?');
		values.push(JSON.stringify(cleanOptions(input.options)));
	}
	if (input.note !== undefined) {
		sets.push('note = ?');
		values.push(input.note);
	}
	if (input.priority !== undefined) {
		sets.push('priority = ?');
		values.push(input.priority);
	}
	if (!sets.length) return false;
	const result = await db
		.prepare(
			`UPDATE wishlist_items SET ${sets.join(', ')}
			 WHERE id = ? AND wishlist_id = ?
			   AND EXISTS (SELECT 1 FROM wishlists w WHERE w.id = ? AND w.owner_id = ?)`
		)
		.bind(...values, itemId, wishlistId, wishlistId, ownerId)
		.run();
	const changed = (result.meta?.changes ?? 0) > 0;
	if (changed) await touch(db, wishlistId);
	return changed;
}

export async function removeItem(
	db: D1Database,
	ownerId: string,
	wishlistId: string,
	itemId: string
): Promise<boolean> {
	const result = await db
		.prepare(
			`DELETE FROM wishlist_items WHERE id = ? AND wishlist_id = ?
			 AND EXISTS (SELECT 1 FROM wishlists w WHERE w.id = ? AND w.owner_id = ?)`
		)
		.bind(itemId, wishlistId, wishlistId, ownerId)
		.run();
	const changed = (result.meta?.changes ?? 0) > 0;
	if (changed) await touch(db, wishlistId);
	return changed;
}

// ---- reading ---------------------------------------------------------------------------------

async function loadItems(db: D1Database, wishlistId: string) {
	const { results } = await db
		.prepare(
			`SELECT i.id, i.product_id, i.quantity_wanted, i.options, i.note, i.priority,
			        ${TAKEN_SQL} AS taken,
			        p.id AS p_id, p.slug, p.name, p.image_url, p.price_cents, p.currency, p.type, p.active
			 FROM wishlist_items i
			 LEFT JOIN commerce_products p ON p.id = i.product_id
			 WHERE i.wishlist_id = ?
			 ORDER BY i.priority DESC, i.created_at, i.rowid`
		)
		.bind(wishlistId)
		.all<Row>();
	return results;
}

function toItemView(row: Row): PublicWishlistItem & { taken: number } {
	let options: Record<string, string> = {};
	try {
		options = cleanOptions(JSON.parse(String(row.options)));
	} catch {
		// an unreadable options blob shows as no options
	}
	const wanted = Number(row.quantity_wanted);
	const taken = Number(row.taken);
	return {
		id: row.id as string,
		product: {
			id: (row.p_id as string | null) ?? (row.product_id as string),
			slug: (row.slug as string | null) ?? '',
			name: (row.name as string | null) ?? 'Unavailable product',
			imageUrl: (row.image_url as string | null) ?? null,
			priceCents: Number(row.price_cents ?? 0),
			currency: (row.currency as string | null) ?? 'usd',
			type: (row.type as string | null) ?? 'physical',
			available: row.p_id !== null && Number(row.active) === 1
		},
		options,
		note: row.note as string,
		priority: Number(row.priority),
		wanted,
		remaining: remainingUnits(wanted, taken),
		taken
	};
}

/** True when the list has items and every one is a digital product that can still be bought. */
function allDigital(items: Array<{ product: { type: string; available: boolean } }>): boolean {
	return (
		items.length > 0 && items.every((i) => i.product.type === 'digital' && i.product.available)
	);
}

/** What the link shows a buyer. Null for an unknown token and for a private list. */
export async function getPublicWishlist(
	db: D1Database,
	token: string
): Promise<PublicWishlist | null> {
	if (!SHARE_TOKEN.test(token)) return null;
	const row = await db
		.prepare(
			`SELECT w.id, w.title, w.note, w.display_name, w.show_country, w.address_id,
			        a.country AS address_country
			 FROM wishlists w LEFT JOIN wishlist_addresses a ON a.id = w.address_id
			 WHERE w.share_token = ? AND w.visibility = 'link'`
		)
		.bind(token)
		.first<Row>();
	if (!row) return null;
	const items = (await loadItems(db, row.id as string)).map(toItemView);
	return {
		title: row.title as string,
		note: row.note as string,
		ownerName: (row.display_name as string) || null,
		country:
			Number(row.show_country) === 1 ? ((row.address_country as string | null) ?? null) : null,
		canReceive: row.address_id !== null || allDigital(items),
		// `taken` is the owner's business in surprise mode and nobody else's: strip it here.
		items: items.map(({ taken: _taken, ...item }) => item)
	};
}

/** The owner's own view of one list. Surprise mode hides purchases and buyers. */
export async function getOwnerWishlist(
	db: D1Database,
	ownerId: string,
	id: string
): Promise<OwnerWishlist | null> {
	const row = await db
		.prepare('SELECT * FROM wishlists WHERE id = ? AND owner_id = ?')
		.bind(id, ownerId)
		.first<Row>();
	if (!row) return null;
	const surprise = Number(row.surprise) === 1;
	const items = (await loadItems(db, id)).map(toItemView);
	let gifts: OwnerGift[] = [];
	if (!surprise) {
		const { results } = await db
			.prepare(
				`SELECT wo.order_id, wo.from_name, wo.message, o.status, o.created_at
				 FROM wishlist_orders wo JOIN commerce_orders o ON o.id = wo.order_id
				 WHERE wo.wishlist_id = ? AND o.status IN ('paid', 'fulfilling', 'shipped', 'delivered')
				 ORDER BY o.created_at DESC`
			)
			.bind(id)
			.all<Row>();
		gifts = results.map((r) => ({
			orderId: r.order_id as string,
			fromName: (r.from_name as string | null) ?? null,
			message: r.message as string,
			status: r.status as string,
			createdAt: r.created_at as string
		}));
	}
	return {
		id,
		title: row.title as string,
		note: row.note as string,
		shareToken: row.share_token as string,
		visibility: row.visibility as 'link' | 'private',
		addressId: (row.address_id as string | null) ?? null,
		displayName: row.display_name as string,
		showCountry: Number(row.show_country) === 1,
		surprise,
		items: items.map(({ taken, ...item }) => ({ ...item, purchased: surprise ? null : taken })),
		gifts,
		createdAt: row.created_at as string,
		updatedAt: row.updated_at as string
	};
}

// ---- gift checkout ---------------------------------------------------------------------------

export interface GiftTarget {
	wishlistId: string;
	ownerId: string;
	/**
	 * The sealed address; the route opens it and copies it onto the order. Never sent to a buyer.
	 * Null for a list of digital items only, which needs no address.
	 */
	sealed: string | null;
	addressId: string | null;
	country: string | null;
	items: Map<string, { productId: string; options: Record<string, string>; remaining: number }>;
}

/**
 * What a gift checkout needs, by share token. Null for an unknown or private list, and for a list
 * with no address unless everything on it is digital (nothing to ship, so nowhere to ship to).
 */
export async function giftTarget(db: D1Database, token: string): Promise<GiftTarget | null> {
	if (!SHARE_TOKEN.test(token)) return null;
	const row = await db
		.prepare(
			`SELECT w.id, w.owner_id, a.id AS address_id, a.sealed, a.country
			 FROM wishlists w LEFT JOIN wishlist_addresses a ON a.id = w.address_id
			 WHERE w.share_token = ? AND w.visibility = 'link'`
		)
		.bind(token)
		.first<Row>();
	if (!row) return null;
	const items = new Map<
		string,
		{ productId: string; options: Record<string, string>; remaining: number }
	>();
	const loaded = await loadItems(db, row.id as string);
	if (row.address_id === null && !allDigital(loaded.map(toItemView))) return null;
	for (const raw of loaded) {
		const view = toItemView(raw);
		items.set(view.id, {
			productId: raw.product_id as string,
			options: view.options,
			remaining: view.remaining
		});
	}
	return {
		wishlistId: row.id as string,
		ownerId: row.owner_id as string,
		sealed: (row.sealed as string | null) ?? null,
		addressId: (row.address_id as string | null) ?? null,
		country: (row.country as string | null) ?? null,
		items
	};
}

/**
 * Claim units for a gift order. Each claim is one guarded statement: it inserts only while the
 * item still has enough left (GiftCore.CanClaim), so two buyers racing for the last unit cannot
 * both get it. Returns false, and cancels the order, when any claim did not land.
 */
export async function claimForOrder(
	db: D1Database,
	input: {
		orderId: string;
		wishlistId: string;
		claims: Array<{ itemId: string; quantity: number }>;
		fromName: string | null;
		message: string;
	}
): Promise<boolean> {
	const statements = [
		db
			.prepare(
				'INSERT INTO wishlist_orders (order_id, wishlist_id, from_name, message) VALUES (?, ?, ?, ?)'
			)
			.bind(input.orderId, input.wishlistId, input.fromName, input.message),
		...input.claims.map((claim) =>
			db
				.prepare(
					`INSERT INTO wishlist_claims (order_id, item_id, quantity)
					 SELECT ?, i.id, ? FROM wishlist_items i
					 WHERE i.id = ? AND i.wishlist_id = ?
					   AND ? >= 1 AND ? <= i.quantity_wanted - ${TAKEN_SQL}`
				)
				.bind(
					input.orderId,
					claim.quantity,
					claim.itemId,
					input.wishlistId,
					claim.quantity,
					claim.quantity
				)
		)
	];
	await db.batch(statements);
	const landed = await db
		.prepare('SELECT COUNT(*) AS n FROM wishlist_claims WHERE order_id = ?')
		.bind(input.orderId)
		.first<Row>();
	if (Number(landed?.n ?? 0) === input.claims.length) return true;
	await db
		.prepare(
			`UPDATE commerce_orders SET status = 'cancelled', updated_at = datetime('now')
			 WHERE id = ? AND status = 'pending'`
		)
		.bind(input.orderId)
		.run();
	return false;
}

/** The owner of the list a gift order came from, and its title: for the "your gift shipped" notice. */
export async function giftOwnerOf(
	db: D1Database,
	orderId: string
): Promise<{ ownerId: string; title: string; fromName: string | null; surprise: boolean } | null> {
	const row = await db
		.prepare(
			`SELECT w.owner_id, w.title, w.surprise, wo.from_name
			 FROM wishlist_orders wo JOIN wishlists w ON w.id = wo.wishlist_id WHERE wo.order_id = ?`
		)
		.bind(orderId)
		.first<Row>();
	return row
		? {
				ownerId: row.owner_id as string,
				title: row.title as string,
				fromName: (row.from_name as string | null) ?? null,
				surprise: Number(row.surprise) === 1
			}
		: null;
}

export { CommerceConflictError };
