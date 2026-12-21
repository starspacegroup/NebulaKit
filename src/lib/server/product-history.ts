/**
 * Products with history: every save is a revision, a delete leaves a snapshot
 * that can be put back, and any revision can be restored.
 *
 * History is opt-in (`revisions_enabled`, see revisions.ts). While it is off
 * these wrappers are the bare store calls, so an install behaves as before.
 * The commerce package stays unaware of revisions.
 */
import type { D1Database } from '@cloudflare/workers-types';
import {
	CommerceConflictError,
	createProduct,
	deleteProduct,
	getProduct,
	updateProduct,
	type Product,
	type ProductInput
} from '@nebulakit/commerce';
import {
	ensureBaseline,
	getRevision,
	markRestored,
	recordRevision,
	revisionsEnabled,
	type Revision
} from './revisions';

function snapshotOf(product: Product): Record<string, unknown> {
	return { ...product };
}

/** The fields a product can be written back from. */
export function productInputFrom(snapshot: Record<string, unknown>): ProductInput | null {
	if (
		typeof snapshot.slug !== 'string' ||
		typeof snapshot.name !== 'string' ||
		typeof snapshot.priceCents !== 'number'
	) {
		return null;
	}
	const google =
		snapshot.google && typeof snapshot.google === 'object'
			? (snapshot.google as ProductInput['google'])
			: undefined;
	return {
		slug: snapshot.slug,
		name: snapshot.name,
		description: typeof snapshot.description === 'string' ? snapshot.description : '',
		priceCents: snapshot.priceCents,
		currency: typeof snapshot.currency === 'string' ? snapshot.currency : 'usd',
		imageUrl: typeof snapshot.imageUrl === 'string' ? snapshot.imageUrl : null,
		type: snapshot.type === 'digital' ? 'digital' : 'physical',
		printfulVariantId:
			typeof snapshot.printfulVariantId === 'number' ? snapshot.printfulVariantId : null,
		active: snapshot.active !== false,
		...(google ? { google } : {})
	};
}

export async function createProductWithHistory(
	db: D1Database,
	input: ProductInput,
	actor?: string | null
): Promise<Product> {
	const product = await createProduct(db, input);
	if (await revisionsEnabled(db)) {
		await recordRevision(db, {
			entityType: 'product',
			entityId: product.id,
			label: product.name,
			action: 'create',
			snapshot: snapshotOf(product),
			actor
		});
	}
	return product;
}

export async function updateProductWithHistory(
	db: D1Database,
	id: string,
	patch: Partial<ProductInput>,
	actor?: string | null
): Promise<Product | null> {
	if (!(await revisionsEnabled(db))) return updateProduct(db, id, patch);
	const before = await getProduct(db, id);
	if (before) {
		await ensureBaseline(db, {
			entityType: 'product',
			entityId: id,
			label: before.name,
			snapshot: snapshotOf(before)
		});
	}
	const after = await updateProduct(db, id, patch);
	if (after) {
		await recordRevision(db, {
			entityType: 'product',
			entityId: id,
			label: after.name,
			action: 'update',
			snapshot: snapshotOf(after),
			actor
		});
	}
	return after;
}

/** Deletes the product; with history on, returns the id of the revision that undoes it. */
export async function deleteProductWithHistory(
	db: D1Database,
	id: string,
	actor?: string | null
): Promise<{ deleted: boolean; revisionId: string | null }> {
	const on = await revisionsEnabled(db);
	const before = on ? await getProduct(db, id) : null;
	const deleted = await deleteProduct(db, id);
	if (!on || !before || !deleted) return { deleted, revisionId: null };
	// Written after the delete went through, so a refused delete leaves no false entry.
	const revisionId = await recordRevision(db, {
		entityType: 'product',
		entityId: before.id,
		label: before.name,
		action: 'delete',
		snapshot: snapshotOf(before),
		actor
	});
	return { deleted, revisionId };
}

export type RestoreResult =
	{ ok: true; productId: string; name: string } | { ok: false; error: string };

/**
 * Put a product back to a revision's state. If the product still exists its
 * fields are rewritten; if it was deleted it is recreated under its old id.
 */
export async function restoreProductRevision(
	db: D1Database,
	revisionId: string,
	actor?: string | null
): Promise<RestoreResult> {
	const revision: Revision | null = await getRevision(db, revisionId);
	if (!revision || revision.entityType !== 'product') {
		return { ok: false, error: 'That revision no longer exists.' };
	}
	if (revision.action === 'delete' && revision.restoredAt) {
		return { ok: false, error: 'That product was already restored.' };
	}
	const input = productInputFrom(revision.snapshot);
	if (!input) return { ok: false, error: 'That revision cannot be restored.' };
	const id = revision.entityId;
	try {
		const existing = await getProduct(db, id);
		let product: Product | null;
		if (existing) {
			await ensureBaseline(db, {
				entityType: 'product',
				entityId: id,
				label: existing.name,
				snapshot: snapshotOf(existing)
			});
			product = await updateProduct(db, id, input);
		} else {
			product = await createProduct(db, input, id);
			if (typeof revision.snapshot.createdAt === 'string') {
				await db
					.prepare('UPDATE commerce_products SET created_at = ? WHERE id = ?')
					.bind(revision.snapshot.createdAt, id)
					.run();
				product = await getProduct(db, id);
			}
		}
		if (!product) return { ok: false, error: 'The product could not be restored.' };
		if (revision.action === 'delete') await markRestored(db, revision.id);
		await recordRevision(db, {
			entityType: 'product',
			entityId: id,
			label: product.name,
			action: 'restore',
			snapshot: snapshotOf(product),
			actor
		});
		return { ok: true, productId: id, name: product.name };
	} catch (err) {
		if (err instanceof CommerceConflictError) {
			return {
				ok: false,
				error: 'Another product now uses that address (slug), so this one cannot be restored as is.'
			};
		}
		throw err;
	}
}
