import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { changedFields, comparable, stable } from '../../src/lib/revision-diff';
import {
	MAX_REVISIONS_PER_ENTITY,
	ensureBaseline,
	getRevision,
	isUndoableDelete,
	listDeleted,
	listRevisions,
	pruneRevisions,
	recordRevision,
	revisionsEnabled,
	setRevisionsEnabled
} from '../../src/lib/server/revisions';
import {
	createProductWithHistory,
	deleteProductWithHistory,
	productInputFrom,
	restoreProductRevision,
	updateProductWithHistory
} from '../../src/lib/server/product-history';
import {
	deleteRedirectWithHistory,
	restoreRedirectRevision
} from '../../src/lib/server/redirect-history';
import {
	deleteContentItemWithHistory,
	recordContentUpdate,
	contentSnapshot,
	restoreContentRevision
} from '../../src/lib/server/content-history';
import { createRedirect, listRedirects } from '../../src/lib/server/redirects';
import { getProduct } from '@nebulakit/commerce';
import {
	createContentItem,
	createContentTypeInDB,
	deleteContentItem,
	getContentItem,
	updateContentItem
} from '../../src/lib/services/cms';
import { PRUNE_AUDIT_JOB } from '../../src/lib/server/scheduler/jobs/prune-audit';
import * as trash from '../../src/routes/admin/trash/+page.server';
import { GET as listApi } from '../../src/routes/api/cms/[type]/[id]/revisions/+server';
import { GET as viewApi } from '../../src/routes/api/cms/[type]/[id]/revisions/[revisionId]/+server';
import { POST as restoreApi } from '../../src/routes/api/cms/[type]/[id]/revisions/[revisionId]/restore/+server';

const owner = { id: 'o1', isOwner: true, isAdmin: true, login: 'o' };
const shopAdmin = { id: 'a1', isAdmin: true, login: 'a', permissions: ['shop'] };
const nobody = { id: 'u1', login: 'u' };

async function on() {
	const db = createSqliteD1();
	await setRevisionsEnabled(db, true);
	return db;
}

describe('revision-diff', () => {
	it('stable ignores key order and comparable ignores volatile fields', () => {
		expect(stable({ b: 1, a: { d: 1, c: 2 } })).toBe(stable({ a: { c: 2, d: 1 }, b: 1 }));
		expect(comparable({ a: 1, updatedAt: 'x' })).toBe(comparable({ a: 1, updated_at: 'y' }));
		expect(changedFields({ a: 1, b: 2, updatedAt: 'x' }, null)).toEqual([]);
		expect(changedFields({ a: 1, b: 3, updatedAt: 'x' }, { a: 1, b: 2, updatedAt: 'y' })).toEqual([
			'b'
		]);
	});
	it('property: stable is key-order independent', () => {
		fc.assert(
			fc.property(fc.dictionary(fc.string(), fc.integer()), (obj) => {
				const reversed = Object.fromEntries(Object.entries(obj).reverse());
				return stable(obj) === stable(reversed);
			})
		);
	});
});

describe('revisions store', () => {
	it('is off until switched on', async () => {
		const db = createSqliteD1();
		expect(await revisionsEnabled(db)).toBe(false);
		expect(await revisionsEnabled(undefined)).toBe(false);
		await setRevisionsEnabled(db, true);
		expect(await revisionsEnabled(db)).toBe(true);
		await setRevisionsEnabled(db, false);
		expect(await revisionsEnabled(db)).toBe(false);
	});

	it('skips an unchanged save, records a changed one, and lists newest first', async () => {
		const db = await on();
		const base = { entityType: 'redirect' as const, entityId: '1', label: 'r' };
		const first = await recordRevision(db, { ...base, action: 'create', snapshot: { a: 1 } });
		expect(first).toBeTruthy();
		expect(
			await recordRevision(db, { ...base, action: 'update', snapshot: { a: 1, updatedAt: 'z' } })
		).toBeNull();
		await recordRevision(db, { ...base, action: 'update', snapshot: { a: 2 } });
		const list = await listRevisions(db, 'redirect', '1');
		expect(list.map((r) => r.snapshot.a)).toEqual([2, 1]);
		expect(await getRevision(db, 'nope')).toBeNull();
		await ensureBaseline(db, { ...base, snapshot: { a: 9 } });
		expect(await listRevisions(db, 'redirect', '1')).toHaveLength(2);
	});

	it('bounds history per record', async () => {
		const db = await on();
		for (let i = 0; i < MAX_REVISIONS_PER_ENTITY + 5; i++) {
			await recordRevision(db, {
				entityType: 'product',
				entityId: 'p',
				label: 'p',
				action: 'update',
				snapshot: { n: i }
			});
		}
		const list = await listRevisions(db, 'product', 'p', 9999);
		expect(list).toHaveLength(MAX_REVISIONS_PER_ENTITY);
		expect(list[0].snapshot.n).toBe(MAX_REVISIONS_PER_ENTITY + 4);
	});

	it('survives a broken snapshot and a failing database', async () => {
		const db = await on();
		await db
			.prepare(
				"INSERT INTO revisions (id, entity_type, entity_id, label, action, snapshot) VALUES ('x','product','p','p','delete','{oops')"
			)
			.run();
		const row = await getRevision(db, 'x');
		expect(row?.snapshot).toEqual({});
		expect(isUndoableDelete(row!)).toBe(true);
		const broken = {
			prepare: () => {
				throw new Error('down');
			}
		} as never;
		expect(
			await recordRevision(broken, {
				entityType: 'product',
				entityId: 'p',
				label: 'p',
				action: 'delete',
				snapshot: {}
			})
		).toBeNull();
		await ensureBaseline(broken, {
			entityType: 'product',
			entityId: 'p',
			label: 'p',
			snapshot: {}
		});
		expect(await pruneRevisions(broken)).toBe(0);
	});

	it('prunes rows past the retention window only', async () => {
		const db = await on();
		const ins = db.prepare(
			"INSERT INTO revisions (id, entity_type, entity_id, label, action, snapshot, created_at) VALUES (?, 'product', ?, 'p', 'update', '{}', datetime('now', ?))"
		);
		await ins.bind('old', 'a', '-200 days').run();
		await ins.bind('new', 'b', '-2 days').run();
		expect(await pruneRevisions(db, 90)).toBe(1);
		expect(await getRevision(db, 'old')).toBeNull();
		expect(await getRevision(db, 'new')).not.toBeNull();
		expect(await pruneRevisions(db, 0)).toBe(1); // clamped to one day: the 2-day-old row goes
	});

	it('the daily job prunes revisions and reports it', async () => {
		const db = await on();
		await db
			.prepare(
				"INSERT INTO revisions (id, entity_type, entity_id, label, action, snapshot, created_at) VALUES ('o','product','a','p','update','{}', datetime('now','-400 days'))"
			)
			.run();
		const detail = await PRUNE_AUDIT_JOB.run({ db } as never);
		expect(detail.prunedRevisions).toBe(1);
	});
});

describe('products with history', () => {
	const input = { slug: 'tee', name: 'Tee', priceCents: 2500 };

	it('does nothing extra while history is off', async () => {
		const db = createSqliteD1();
		const p = await createProductWithHistory(db, input, 'o1');
		await updateProductWithHistory(db, p.id, { priceCents: 3000 }, 'o1');
		expect(await deleteProductWithHistory(db, p.id, 'o1')).toEqual({
			deleted: true,
			revisionId: null
		});
		expect(await listRevisions(db, 'product', p.id)).toEqual([]);
		expect(await deleteProductWithHistory(db, p.id)).toEqual({ deleted: false, revisionId: null });
	});

	it('records edits, and restores a deleted product under its old id', async () => {
		const db = await on();
		const p = await createProductWithHistory(db, input, 'o1');
		await updateProductWithHistory(db, p.id, { priceCents: 3000 }, 'o1');
		expect(await updateProductWithHistory(db, 'missing', { name: 'x' })).toBeNull();
		const { deleted, revisionId } = await deleteProductWithHistory(db, p.id, 'o1');
		expect(deleted).toBe(true);
		expect(await getProduct(db, p.id)).toBeNull();
		expect((await listDeleted(db)).map((r) => r.label)).toEqual(['Tee']);

		const back = await restoreProductRevision(db, revisionId!, 'o1');
		expect(back).toMatchObject({ ok: true, productId: p.id });
		expect(await getProduct(db, p.id)).toMatchObject({ priceCents: 3000, slug: 'tee' });
		expect(await listDeleted(db)).toEqual([]);
		expect(await restoreProductRevision(db, revisionId!, 'o1')).toMatchObject({ ok: false });
	});

	it('restores an older version of a live product and refuses a taken slug', async () => {
		const db = await on();
		const p = await createProductWithHistory(db, input);
		await updateProductWithHistory(db, p.id, { priceCents: 1 });
		const versions = await listRevisions(db, 'product', p.id);
		const oldest = versions[versions.length - 1];
		const r = await restoreProductRevision(db, oldest.id);
		expect(r.ok).toBe(true);
		expect((await getProduct(db, p.id))?.priceCents).toBe(2500);

		const gone = await deleteProductWithHistory(db, p.id);
		await createProductWithHistory(db, input); // takes the slug
		const conflict = await restoreProductRevision(db, gone.revisionId!);
		expect(conflict).toMatchObject({ ok: false });
		expect(await restoreProductRevision(db, 'nope')).toMatchObject({ ok: false });
	});

	it('refuses a snapshot it cannot read', async () => {
		const db = await on();
		const id = await recordRevision(db, {
			entityType: 'product',
			entityId: 'z',
			label: 'z',
			action: 'delete',
			snapshot: { junk: 1 }
		});
		expect(await restoreProductRevision(db, id!)).toMatchObject({ ok: false });
		expect(
			productInputFrom({ slug: 's', name: 'n', priceCents: 1, google: { brand: 'b' } })
		).toMatchObject({
			google: { brand: 'b' }
		});
	});
});

describe('redirects with history', () => {
	it('keeps a deleted redirect and puts it back', async () => {
		const db = await on();
		const row = await createRedirect(db, { fromPath: '/old', toPath: '/new', status: 301 });
		const { revisionId } = await deleteRedirectWithHistory(db, row.id, 'o1');
		expect(await listRedirects(db)).toEqual([]);
		expect(await restoreRedirectRevision(db, revisionId!, undefined, 'o1')).toMatchObject({
			ok: true
		});
		expect(await listRedirects(db)).toHaveLength(1);
		expect(await restoreRedirectRevision(db, revisionId!, undefined)).toMatchObject({ ok: false });
		expect(await deleteRedirectWithHistory(db, 9999)).toEqual({ deleted: false, revisionId: null });
	});
	it('does not record while history is off, and refuses a clashing restore', async () => {
		const off = createSqliteD1();
		const a = await createRedirect(off, { fromPath: '/a', toPath: '/b', status: 301 });
		expect(await deleteRedirectWithHistory(off, a.id)).toEqual({ deleted: true, revisionId: null });

		const db = await on();
		const r = await createRedirect(db, { fromPath: '/a', toPath: '/b', status: 301 });
		const { revisionId } = await deleteRedirectWithHistory(db, r.id);
		await createRedirect(db, { fromPath: '/a', toPath: '/c', status: 301 });
		expect(await restoreRedirectRevision(db, revisionId!, undefined)).toMatchObject({ ok: false });
		await db.prepare('DELETE FROM redirects').run();
		await createRedirect(db, { fromPath: '/b', toPath: '/a', status: 301 });
		expect(await restoreRedirectRevision(db, revisionId!, undefined)).toMatchObject({ ok: false });
	});
});

async function seedType(db: ReturnType<typeof createSqliteD1>) {
	return createContentTypeInDB(db, {
		name: 'Post',
		slug: 'post',
		fields: [{ name: 'body', label: 'Body', type: 'richtext' } as never],
		settings: {}
	});
}

describe('content with history', () => {
	it('records updates, keeps a delete, restores both', async () => {
		const db = await on();
		const type = (await seedType(db))!;
		const item = (await createContentItem(db, {
			contentTypeSlug: 'post',
			title: 'Hello',
			slug: 'hello',
			status: 'draft',
			fields: { body: '<p>one</p>' }
		}))!;
		const before = await contentSnapshot(db, item);
		const updated = (await updateContentItem(
			db,
			item.id,
			{ title: 'Hello 2', fields: { body: '<p>two</p>' } },
			'o1'
		))!;
		await recordContentUpdate(db, before, item, updated, 'o1');
		const versions = await listRevisions(db, 'content_item', item.id);
		expect(versions).toHaveLength(2);

		const back = await restoreContentRevision(db, versions[1].id, 'o1', 'post');
		expect(back).toMatchObject({ ok: true, title: 'Hello' });
		expect(await restoreContentRevision(db, versions[1].id, 'o1', 'other')).toMatchObject({
			ok: false
		});

		const live = (await getContentItem(db, item.id))!;
		const gone = await deleteContentItemWithHistory(
			db,
			live,
			() => deleteContentItem(db, item.id),
			'o1'
		);
		expect(gone.deleted).toBe(true);
		expect(await getContentItem(db, item.id)).toBeNull();
		const restored = await restoreContentRevision(db, gone.revisionId!, 'o1');
		expect(restored).toMatchObject({ ok: true, typeSlug: 'post' });
		expect(await getContentItem(db, item.id)).not.toBeNull();
		expect(type.id).toBeTruthy();

		const refused = await deleteContentItemWithHistory(db, live, async () => false);
		expect(refused).toEqual({ deleted: false, revisionId: null });
		expect(await restoreContentRevision(db, 'nope', null)).toMatchObject({ ok: false });
	});

	it('re-sanitizes a stored snapshot before it goes back', async () => {
		const db = await on();
		await seedType(db);
		const item = (await createContentItem(db, {
			contentTypeSlug: 'post',
			title: 'T',
			slug: 't',
			status: 'draft',
			fields: { body: '<p>ok</p>' }
		}))!;
		const snap = await contentSnapshot(db, item);
		const id = await recordRevision(db, {
			entityType: 'content_item',
			entityId: item.id,
			label: 'T',
			action: 'update',
			snapshot: { ...snap, fields: { body: '<p>x</p><script>alert(1)</script>' } }
		});
		await restoreContentRevision(db, id!, null);
		const stored = (await getContentItem(db, item.id))!;
		expect(JSON.stringify(stored.fields)).not.toContain('<script');
	});
});

describe('trash page and cms revision routes', () => {
	function ev(db: unknown, user: unknown, form?: Record<string, string>) {
		const body = new FormData();
		for (const [k, v] of Object.entries(form ?? {})) body.set(k, v);
		return {
			locals: { user },
			platform: { env: { DB: db } },
			request: new Request('https://x.test/admin/trash', { method: 'POST', body })
		} as never;
	}

	it('lists only what the admin may restore, and only the owner can toggle', async () => {
		const db = await on();
		const p = await createProductWithHistory(db, { slug: 's', name: 'S', priceCents: 1 });
		const del = await deleteProductWithHistory(db, p.id);
		const r = await createRedirect(db, { fromPath: '/a', toPath: '/b', status: 301 });
		await deleteRedirectWithHistory(db, r.id);

		const seen = (await trash.load(ev(db, shopAdmin) as never)) as {
			items: { kind: string }[];
			enabled: boolean;
			canToggle: boolean;
		};
		expect(seen.items.map((i) => i.kind)).toEqual(['product']);
		expect(seen.canToggle).toBe(false);
		const all = (await trash.load(ev(db, owner) as never)) as { items: unknown[] };
		expect(all.items).toHaveLength(2);

		await expect(trash.load(ev(db, nobody) as never)).rejects.toMatchObject({ status: 403 });
		await expect(trash.load(ev(db, null) as never)).rejects.toMatchObject({ status: 401 });
		await expect(
			trash.load({ locals: { user: owner }, platform: {} } as never)
		).rejects.toMatchObject({ status: 503 });

		await expect(trash.actions.toggle(ev(db, shopAdmin, { enabled: '0' }))).rejects.toMatchObject({
			status: 403
		});
		expect(await trash.actions.toggle(ev(db, owner, { enabled: '0' }))).toMatchObject({
			message: expect.stringContaining('off')
		});
		expect(await revisionsEnabled(db)).toBe(false);
		expect(await trash.actions.toggle(ev(db, owner, { enabled: '1' }))).toMatchObject({
			message: expect.stringContaining('on')
		});

		await expect(
			trash.actions.restore(ev(db, shopAdmin, { revision: 'zzz' }))
		).resolves.toMatchObject({ status: 404 });
		const rev = (await listDeleted(db, 'redirect'))[0];
		await expect(
			trash.actions.restore(ev(db, shopAdmin, { revision: rev.id }))
		).rejects.toMatchObject({ status: 403 });
		expect(
			await trash.actions.restore(ev(db, shopAdmin, { revision: del.revisionId! }))
		).toMatchObject({ message: 'Restored S.' });
		expect(await trash.actions.restore(ev(db, owner, { revision: rev.id }))).toMatchObject({
			message: expect.stringContaining('/a')
		});
		expect(await trash.actions.restore(ev(db, owner, { revision: del.revisionId! }))).toMatchObject(
			{ status: 404 }
		);
	});

	it('restores content from trash and reports a failure', async () => {
		const db = await on();
		await seedType(db);
		const item = (await createContentItem(db, {
			contentTypeSlug: 'post',
			title: 'C',
			slug: 'c',
			status: 'draft',
			fields: { body: '' }
		}))!;
		const gone = await deleteContentItemWithHistory(db, item, () => deleteContentItem(db, item.id));
		expect(
			await trash.actions.restore(ev(db, owner, { revision: gone.revisionId! }))
		).toMatchObject({ message: 'Restored C.' });
		const again = await deleteContentItemWithHistory(db, item, () =>
			deleteContentItem(db, item.id)
		);
		await createContentItem(db, {
			contentTypeSlug: 'post',
			title: 'C2',
			slug: 'c',
			status: 'draft',
			fields: { body: '' }
		});
		const res = await trash.actions.restore(ev(db, owner, { revision: again.revisionId! }));
		expect(res).toMatchObject({ status: 409 });
	});

	it('serves the cms revision routes behind the cms permission', async () => {
		const db = await on();
		await seedType(db);
		const item = (await createContentItem(db, {
			contentTypeSlug: 'post',
			title: 'A',
			slug: 'a',
			status: 'draft',
			fields: { body: '<p>1</p>' }
		}))!;
		const before = await contentSnapshot(db, item);
		const updated = (await updateContentItem(db, item.id, { title: 'B' }))!;
		await recordContentUpdate(db, before, item, updated, 'o1');

		const cms = { id: 'c', isAdmin: true, permissions: ['cms'] };
		const e = (user: unknown, params: Record<string, string>) =>
			({ locals: { user }, platform: { env: { DB: db } }, params }) as never;
		const params = { type: 'post', id: item.id };

		await expect(listApi(e(nobody, params))).rejects.toMatchObject({ status: 403 });
		const list = (await (await listApi(e(cms, params))).json()) as {
			revisions: { id: string; changed: string[] }[];
		};
		expect(list.revisions).toHaveLength(2);
		expect(list.revisions[0].changed).toContain('title');
		await expect(listApi(e(cms, { ...params, type: 'nope' }))).rejects.toMatchObject({
			status: 404
		});
		await expect(
			listApi({ locals: { user: cms }, platform: {}, params } as never)
		).rejects.toMatchObject({ status: 500 });

		const oldest = list.revisions[1].id;
		const one = (await (await viewApi(e(cms, { ...params, revisionId: oldest }))).json()) as {
			revision: { fields: unknown };
		};
		expect(one.revision.fields).toEqual({ body: '<p>1</p>' });
		await expect(viewApi(e(cms, { ...params, revisionId: 'nope' }))).rejects.toMatchObject({
			status: 404
		});
		await expect(
			viewApi(e(cms, { ...params, id: 'other', revisionId: oldest }))
		).rejects.toMatchObject({ status: 404 });

		await expect(restoreApi(e(cms, { ...params, revisionId: 'nope' }))).rejects.toMatchObject({
			status: 404
		});
		await expect(
			restoreApi(e(cms, { ...params, type: 'x', revisionId: oldest }))
		).rejects.toMatchObject({ status: 409 });
		const done = await restoreApi(e(cms, { ...params, revisionId: oldest }));
		expect(((await done.json()) as { title: string }).title).toBe('A');
	});
});

describe('content history edge cases and the item routes', () => {
	it('refuses unreadable, orphaned and clashing snapshots', async () => {
		const db = await on();
		await seedType(db);
		const add = (snapshot: Record<string, unknown>) =>
			recordRevision(db, {
				entityType: 'content_item',
				entityId: 'ghost',
				label: 'g',
				action: 'delete',
				snapshot
			});
		expect(
			await restoreContentRevision(
				db,
				(await add({ contentTypeId: 'nope', title: 't', slug: 's' }))!,
				null
			)
		).toMatchObject({ ok: false });
		const typeId = (await db
			.prepare("SELECT id FROM content_types WHERE slug='post'")
			.first<{ id: string }>())!.id;
		expect(
			await restoreContentRevision(db, (await add({ contentTypeId: typeId }))!, null)
		).toMatchObject({ ok: false });
		// Recreated with a stale author and missing tag, then a clash on the slug.
		const ok = await add({
			contentTypeId: typeId,
			title: 'G',
			slug: 'g',
			authorId: 'nobody',
			tagIds: ['gone', 7],
			fields: null,
			showInCommandPalette: false
		});
		expect(await restoreContentRevision(db, ok!, null)).toMatchObject({ ok: true, title: 'G' });
		const clash = await recordRevision(db, {
			entityType: 'content_item',
			entityId: 'ghost2',
			label: 'g',
			action: 'delete',
			snapshot: { contentTypeId: typeId, title: 'G', slug: 'g' }
		});
		expect(await restoreContentRevision(db, clash!, null)).toMatchObject({ ok: false });
	});

	it('records through PUT and DELETE only when history is on', async () => {
		const { PUT, DELETE } = await import('../../src/routes/api/cms/[type]/[id]/+server');
		for (const enabled of [false, true]) {
			const db = createSqliteD1();
			if (enabled) await setRevisionsEnabled(db, true);
			await seedType(db);
			const item = (await createContentItem(db, {
				contentTypeSlug: 'post',
				title: 'P',
				slug: 'p',
				status: 'draft',
				fields: { body: '' }
			}))!;
			const base = {
				locals: { user: owner },
				platform: { env: { DB: db } },
				params: { type: 'post', id: item.id }
			};
			const put = await PUT({
				...base,
				url: new URL('https://x.test/'),
				request: new Request('https://x.test/', {
					method: 'PUT',
					body: JSON.stringify({ title: 'P2' })
				})
			} as never);
			expect(put.status).toBe(200);
			expect((await DELETE(base as never)).status).toBe(200);
			const kept = await listRevisions(db, 'content_item', item.id);
			expect(kept.length).toBe(enabled ? 3 : 0);
		}
	});
});
