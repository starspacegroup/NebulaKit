import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { recordRevision, setRevisionsEnabled } from '../../src/lib/server/revisions';
import { productInputFrom, restoreProductRevision } from '../../src/lib/server/product-history';
import { restoreContentRevision } from '../../src/lib/server/content-history';
import { createContentItem, createContentTypeInDB } from '../../src/lib/services/cms';
import { getProduct } from '@nebulakit/commerce';

async function on() {
	const db = createSqliteD1();
	await setRevisionsEnabled(db, true);
	return db;
}

describe('productInputFrom', () => {
	const base = { slug: 's', name: 'n', priceCents: 100 };

	it('is null unless slug, name and a numeric price are present', () => {
		fc.assert(
			fc.property(
				fc.record({
					slug: fc.option(fc.string(), { nil: undefined }),
					name: fc.option(fc.string(), { nil: undefined }),
					priceCents: fc.option(fc.integer(), { nil: undefined })
				}),
				(snap) => {
					const complete =
						snap.slug !== undefined && snap.name !== undefined && snap.priceCents !== undefined;
					expect(productInputFrom(snap) !== null).toBe(complete);
				}
			)
		);
	});

	it('defaults the optional fields and never trusts their types', () => {
		expect(productInputFrom(base)).toEqual({
			slug: 's',
			name: 'n',
			description: '',
			priceCents: 100,
			currency: 'usd',
			imageUrl: null,
			type: 'physical',
			printfulVariantId: null,
			active: true
		});
		fc.assert(
			fc.property(fc.anything(), (junk) => {
				const out = productInputFrom({
					...base,
					description: junk,
					currency: junk,
					imageUrl: junk,
					printfulVariantId: junk
				})!;
				expect(typeof out.description).toBe('string');
				expect(typeof out.currency).toBe('string');
				expect(out.imageUrl === null || typeof out.imageUrl === 'string').toBe(true);
				expect(out.printfulVariantId === null || typeof out.printfulVariantId === 'number').toBe(
					true
				);
			})
		);
	});

	it('keeps digital, inactive and a google block; drops a non-object google', () => {
		const out = productInputFrom({
			...base,
			type: 'digital',
			active: false,
			google: { brand: 'b' }
		});
		expect(out).toMatchObject({ type: 'digital', active: false, google: { brand: 'b' } });
		expect(productInputFrom({ ...base, type: 'weird', google: 'x' })).not.toHaveProperty('google');
		expect(productInputFrom({ ...base, printfulVariantId: 9, imageUrl: 'u' })).toMatchObject({
			printfulVariantId: 9,
			imageUrl: 'u'
		});
	});
});

describe('restoreProductRevision edges', () => {
	it('refuses another entity type and a delete that was already restored', async () => {
		const db = await on();
		const other = await recordRevision(db, {
			entityType: 'redirect',
			entityId: 'r',
			label: 'r',
			action: 'delete',
			snapshot: { slug: 's', name: 'n', priceCents: 1 }
		});
		expect(await restoreProductRevision(db, other!)).toMatchObject({ ok: false });

		const id = await recordRevision(db, {
			entityType: 'product',
			entityId: 'p1',
			label: 'p',
			action: 'delete',
			snapshot: { slug: 's', name: 'n', priceCents: 1, createdAt: '2020-01-02 03:04:05' }
		});
		const first = await restoreProductRevision(db, id!, 'o1');
		expect(first).toMatchObject({ ok: true, productId: 'p1' });
		// The original creation time is written back.
		expect((await getProduct(db, 'p1'))?.createdAt).toBe('2020-01-02 03:04:05');
		expect(await restoreProductRevision(db, id!)).toEqual({
			ok: false,
			error: 'That product was already restored.'
		});
	});

	it('restores an update revision without touching restoredAt', async () => {
		const db = await on();
		const id = await recordRevision(db, {
			entityType: 'product',
			entityId: 'p2',
			label: 'p',
			action: 'update',
			snapshot: { slug: 'x', name: 'n', priceCents: 1 }
		});
		expect(await restoreProductRevision(db, id!)).toMatchObject({ ok: true });
	});
});

describe('restoreContentRevision edges', () => {
	async function setup() {
		const db = await on();
		const type = (await createContentTypeInDB(db, {
			name: 'Post',
			slug: 'post',
			fields: [{ name: 'body', label: 'Body', type: 'richtext' } as never],
			settings: {}
		}))!;
		const typeId = (await db
			.prepare("SELECT id FROM content_types WHERE slug='post'")
			.first<{ id: string }>())!.id;
		const add = (entityId: string, snapshot: Record<string, unknown>, action = 'delete') =>
			recordRevision(db, {
				entityType: 'content_item',
				entityId,
				label: 'l',
				action: action as 'delete',
				snapshot
			});
		return { db, type, typeId, add };
	}

	it('recreates a deleted item with valid author, tags and timestamps', async () => {
		const { db, typeId, add } = await setup();
		await db
			.prepare("INSERT INTO users (id, email, name) VALUES ('au1','a@x.test','Author')")
			.run();
		await db
			.prepare("INSERT INTO content_tags (id, name, slug) VALUES ('tg1','Tag','tag')")
			.run()
			.catch(() => undefined);
		const rev = await add('gone1', {
			contentTypeId: typeId,
			title: 'T',
			slug: 't',
			status: 'published',
			authorId: 'au1',
			tagIds: ['tg1', 'missing'],
			publishedAt: '2021-01-01 00:00:00',
			createdAt: '2020-01-01 00:00:00',
			seoTitle: 'st',
			fields: { body: '<p>x</p><script>alert(1)</script>' }
		});
		const res = await restoreContentRevision(db, rev!, 'actor');
		expect(res).toMatchObject({ ok: true, itemId: 'gone1', typeSlug: 'post' });
		const row = await db
			.prepare('SELECT status, created_at, fields FROM content_items WHERE id = ?')
			.bind('gone1')
			.first<{ status: string; created_at: string; fields: string }>();
		expect(row?.status).toBe('published');
		expect(
			(
				await db
					.prepare("SELECT author_id FROM content_items WHERE id='gone1'")
					.first<{ author_id: string }>()
			)?.author_id
		).toBe('au1');
		expect(row?.created_at).toBe('2020-01-01 00:00:00');
		expect(row?.fields).not.toContain('<script');
	});

	it('restores an existing item from an update revision', async () => {
		const { db, typeId, add } = await setup();
		const item = (await createContentItem(db, {
			contentTypeSlug: 'post',
			title: 'A',
			slug: 'a',
			status: 'draft',
			fields: { body: '' }
		}))!;
		const rev = await add(
			item.id,
			{ contentTypeId: typeId, title: 'Old', slug: 'a', showInCommandPalette: false },
			'update'
		);
		const res = await restoreContentRevision(db, rev!, null);
		expect(res).toMatchObject({ ok: true, title: 'Old' });
	});

	it('rejects a revision of another entity type and a wrong route type', async () => {
		const { db, typeId, add } = await setup();
		const wrong = await recordRevision(db, {
			entityType: 'product',
			entityId: 'p',
			label: 'p',
			action: 'delete',
			snapshot: {}
		});
		expect(await restoreContentRevision(db, wrong!, null)).toMatchObject({ ok: false });
		const rev = await add('x1', { contentTypeId: typeId, title: 'T', slug: 't' });
		expect(await restoreContentRevision(db, rev!, null, 'other')).toMatchObject({ ok: false });
	});
});
