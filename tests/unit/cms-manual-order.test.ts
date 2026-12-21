import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import { assignSlots, moveId } from '../../src/lib/cms/order';
import {
	createContentItem,
	createContentTypeInDB,
	listContentItems,
	reorderContentItems
} from '../../src/lib/services/cms';
import { POST } from '../../src/routes/api/cms/[type]/reorder/+server';

describe('assignSlots / moveId (pure)', () => {
	it('hands the held slots back in order and forces them strictly increasing', () => {
		expect(assignSlots(['a', 'b', 'c'], [7, 3, 5])).toEqual([3, 5, 7]);
		expect(assignSlots(['a', 'b', 'c'], [0, 0, 0])).toEqual([0, 1, 2]);
		expect(assignSlots(['a', 'b', 'c'], [4])).toEqual([4, 5, 6]);
		expect(assignSlots(['a'], [])).toEqual([0]);
	});
	it('property: slots are strictly increasing and never below the smallest held', () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 0, max: 50 }), { minLength: 1, maxLength: 20 }),
				(held) => {
					const slots = assignSlots(held.map(String), held);
					return (
						slots.length === held.length &&
						slots.every((s, i) => i === 0 || s > slots[i - 1]) &&
						slots[0] === Math.min(...held)
					);
				}
			)
		);
	});
	it('moveId moves one id and keeps the rest in order', () => {
		expect(moveId(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
		expect(moveId(['a', 'b'], 'zz', 0)).toEqual(['a', 'b']);
		expect(moveId(['a', 'b'], 'a', NaN)).toEqual(['a', 'b']);
		expect(moveId(['a', 'b', 'c'], 'c', -4)).toEqual(['c', 'a', 'b']);
		expect(moveId(['a', 'b', 'c'], 'a', 99)).toEqual(['b', 'c', 'a']);
	});
	it('property: a move is a permutation that places the id where asked', () => {
		fc.assert(
			fc.property(
				fc.uniqueArray(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 12 }),
				fc.nat(30),
				fc.nat(30),
				(ids, pick, to) => {
					const id = ids[pick % ids.length];
					const out = moveId(ids, id, to);
					return (
						[...out].sort().join() === [...ids].sort().join() &&
						out.indexOf(id) === Math.min(to, ids.length - 1)
					);
				}
			)
		);
	});
});

async function seed() {
	const db = createSqliteD1();
	await createContentTypeInDB(db, {
		name: 'Guide',
		slug: 'guide',
		fields: [],
		settings: { defaultSort: 'sort_order', defaultSortDirection: 'asc' }
	});
	await createContentTypeInDB(db, { name: 'Other', slug: 'other', fields: [], settings: {} });
	const ids: string[] = [];
	for (const title of ['One', 'Two', 'Three', 'Four']) {
		ids.push((await createContentItem(db, { contentTypeSlug: 'guide', title, fields: {} }))!.id);
	}
	const type = (await db
		.prepare("SELECT id FROM content_types WHERE slug='guide'")
		.first<{ id: string }>())!;
	return { db, ids, typeId: type.id };
}

const titles = async (db: ReturnType<typeof createSqliteD1>, typeId: string) =>
	(await listContentItems(db, typeId, { sortBy: 'sort_order', sortDirection: 'asc' })).items.map(
		(i) => i.title
	);

describe('reorderContentItems', () => {
	it('appends new items and lists them in manual order', async () => {
		const { db, typeId } = await seed();
		expect(await titles(db, typeId)).toEqual(['One', 'Two', 'Three', 'Four']);
	});

	it('reorders, and a partial reorder leaves the other items in place', async () => {
		const { db, ids, typeId } = await seed();
		expect(await reorderContentItems(db, typeId, [ids[3], ids[2], ids[1], ids[0]])).toBe(true);
		expect(await titles(db, typeId)).toEqual(['Four', 'Three', 'Two', 'One']);
		// Swap only the two at the end; the first two keep their places.
		expect(await reorderContentItems(db, typeId, [ids[0], ids[1]])).toBe(true);
		expect(await titles(db, typeId)).toEqual(['Four', 'Three', 'One', 'Two']);
	});

	it('refuses empty, repeated, foreign and unknown ids', async () => {
		const { db, ids, typeId } = await seed();
		const foreign = (await createContentItem(db, {
			contentTypeSlug: 'other',
			title: 'X',
			fields: {}
		}))!.id;
		expect(await reorderContentItems(db, typeId, [])).toBe(false);
		expect(await reorderContentItems(db, typeId, [ids[0], ids[0]])).toBe(false);
		expect(await reorderContentItems(db, typeId, [ids[0], foreign])).toBe(false);
		expect(await reorderContentItems(db, typeId, ['nope'])).toBe(false);
		expect(await titles(db, typeId)).toEqual(['One', 'Two', 'Three', 'Four']);
	});

	it('property: any shuffle round-trips through the database', async () => {
		const { db, ids, typeId } = await seed();
		await fc.assert(
			fc.asyncProperty(fc.shuffledSubarray(ids, { minLength: 1 }), async (order) => {
				const before = new Map(
					(
						await listContentItems(db, typeId, { sortBy: 'sort_order', sortDirection: 'asc' })
					).items.map((i, n) => [i.id, n])
				);
				await reorderContentItems(db, typeId, order);
				const after = (
					await listContentItems(db, typeId, { sortBy: 'sort_order', sortDirection: 'asc' })
				).items.map((i) => i.id);
				// the touched items appear in the requested relative order, all items survive
				const touched = after.filter((id) => order.includes(id));
				return touched.join() === order.join() && after.length === before.size;
			}),
			{ numRuns: 25 }
		);
	});
});

describe('POST /api/cms/[type]/reorder', () => {
	const call = (db: unknown, user: unknown, body: unknown, type = 'guide') =>
		POST({
			locals: { user },
			platform: { env: { DB: db } },
			params: { type },
			request: new Request('https://x.test/', {
				method: 'POST',
				body: typeof body === 'string' ? body : JSON.stringify(body)
			})
		} as never);
	const cms = { id: 'c', isAdmin: true, permissions: ['cms'] };

	it('needs the cms permission and a database', async () => {
		const { db, ids } = await seed();
		await expect(call(db, { id: 'n' }, { itemIds: ids })).rejects.toMatchObject({ status: 403 });
		await expect(call(undefined, cms, { itemIds: ids })).rejects.toMatchObject({ status: 500 });
	});
	it('validates the type and the body', async () => {
		const { db, ids } = await seed();
		await expect(call(db, cms, { itemIds: ids }, 'nope')).rejects.toMatchObject({ status: 404 });
		await expect(call(db, cms, 'not json')).rejects.toMatchObject({ status: 400 });
		await expect(call(db, cms, { itemIds: [] })).rejects.toMatchObject({ status: 400 });
		await expect(
			call(db, cms, { itemIds: Array.from({ length: 501 }, (_, i) => `i${i}`) })
		).rejects.toMatchObject({ status: 400 });
		await expect(call(db, cms, { itemIds: ['missing'] })).rejects.toMatchObject({ status: 400 });
	});
	it('saves the order', async () => {
		const { db, ids, typeId } = await seed();
		const res = await call(db, cms, { itemIds: [...ids].reverse() });
		expect(await res.json()).toEqual({ success: true });
		expect(await titles(db, typeId)).toEqual(['Four', 'Three', 'Two', 'One']);
	});
});
