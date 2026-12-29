import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
	countGuardedElements,
	describeContentLoss,
	detectContentLoss,
	GUARDED_ELEMENTS
} from '../../src/lib/cms/content-loss';
import {
	elementFromHtml,
	PreservedBlock
} from '../../src/lib/cms/richtext-preserved-block-extension';

const defs = [
	{ name: 'body', type: 'richtext' },
	{ name: 'subtitle', type: 'text' }
] as never;

const SVG = '<svg viewBox="0 0 1 1"><text>Q1</text></svg>';
const TABLE = '<table><tbody><tr><td>a</td></tr></tbody></table>';

describe('content loss detection (properties)', () => {
	const part = fc.constantFrom(
		SVG,
		TABLE,
		'<figure><figcaption>c</figcaption></figure>',
		'<p>x</p>',
		'<h2>t</h2>'
	);
	const html = fc.array(part, { maxLength: 8 }).map((a) => a.join(''));

	it('never reports a loss when nothing is removed, or when only prose changes', () => {
		fc.assert(
			fc.property(html, html, (a, extra) => {
				expect(detectContentLoss({ body: a }, { body: a + extra }, defs)).toEqual([]);
				expect(detectContentLoss({ body: a }, { body: a }, defs)).toEqual([]);
			})
		);
	});

	it('reports exactly the guarded elements whose count fell', () => {
		fc.assert(
			fc.property(html, html, (before, after) => {
				const b = countGuardedElements(before);
				const a = countGuardedElements(after);
				const losses = detectContentLoss({ body: before }, { body: after }, defs);
				const expected = GUARDED_ELEMENTS.filter((e) => a[e.key] < b[e.key]).map((e) => e.key);
				expect(losses.map((l) => l.key)).toEqual(expected);
				for (const l of losses) expect(l.after).toBeLessThan(l.before);
			})
		);
	});

	it('ignores fields absent from the payload, non-richtext fields and missing sides', () => {
		expect(detectContentLoss({ body: SVG }, {}, defs)).toEqual([]);
		expect(detectContentLoss({ subtitle: SVG }, { subtitle: '' }, defs)).toEqual([]);
		expect(detectContentLoss(null, { body: '' }, defs)).toEqual([]);
		expect(detectContentLoss({ body: SVG }, undefined, defs)).toEqual([]);
		expect(detectContentLoss({ body: 1 }, { body: '' }, defs)).toEqual([]);
		expect(countGuardedElements(undefined).svg).toBe(0);
	});

	it('names what would be lost', () => {
		const losses = detectContentLoss({ body: SVG + SVG + TABLE }, { body: '<p>x</p>' }, defs);
		const text = describeContentLoss(losses);
		expect(text).toContain('2 inline SVGs from "body"');
		expect(text).toContain('1 table from "body"');
		expect(text).toContain('nothing has been written');
	});
});

describe('PUT /api/cms/[type]/[id] guard', () => {
	const item = { id: 'i1', contentTypeId: 't1', fields: { body: SVG }, publishedAt: null };
	const type = {
		id: 't1',
		slug: 'posts',
		fields: [{ name: 'body', type: 'richtext' }],
		settings: {}
	};
	const update = vi.fn(async () => ({ ...item, slug: 's' }));

	beforeEach(() => {
		vi.resetModules();
		update.mockClear();
		vi.doMock('$lib/services/cms', () => ({
			getContentTypeBySlug: async () => type,
			getContentItem: async () => item,
			updateContentItem: update,
			getItemTags: async () => [],
			deleteContentItem: async () => true
		}));
		vi.doMock('$lib/server/revisions', () => ({ revisionsEnabled: async () => false }));
	});

	async function put(body: object) {
		const { PUT } = await import('../../src/routes/api/cms/[type]/[id]/+server');
		return PUT({
			platform: { env: { DB: {} } },
			locals: { user: { id: 'u', isOwner: true } },
			params: { type: 'posts', id: 'i1' },
			url: new URL('http://x/'),
			request: new Request('http://x/', { method: 'PUT', body: JSON.stringify(body) })
		} as never);
	}

	it('refuses a save that loses an svg, writing nothing', async () => {
		await expect(put({ fields: { body: '<p>flattened</p>' } })).rejects.toMatchObject({
			status: 409
		});
		expect(update).not.toHaveBeenCalled();
	});

	it('saves when nothing is lost, when no fields are sent, or when the caller confirms', async () => {
		expect((await put({ fields: { body: `${SVG}<p>more</p>` } })).status).toBe(200);
		expect((await put({ title: 'only a title' })).status).toBe(200);
		expect((await put({ fields: { body: '<p>gone</p>' }, allowContentLoss: true })).status).toBe(
			200
		);
		expect(update).toHaveBeenCalledTimes(3);
	});
});

describe('PreservedBlock extension', () => {
	it('round-trips svg, figure and table through the editor unchanged', () => {
		const html = `<p>a</p><figure>${SVG}<figcaption>cap</figcaption></figure>${TABLE}<p>z</p>`;
		const editor = new Editor({ extensions: [StarterKit, PreservedBlock], content: html });
		const out = editor.getHTML();
		editor.destroy();
		for (const e of GUARDED_ELEMENTS.filter((g) =>
			['svg', 'figure', 'figcaption', 'table'].includes(g.key)
		)) {
			expect(countGuardedElements(out)[e.key]).toBe(countGuardedElements(html)[e.key]);
		}
		expect(detectContentLoss({ body: html }, { body: out }, defs)).toEqual([]);
	});

	it('elementFromHtml tolerates empty and non-string input', () => {
		expect(elementFromHtml('')).toBeNull();
		expect(elementFromHtml(5 as never)).toBeNull();
		expect(elementFromHtml('<svg></svg>')?.tagName.toLowerCase()).toBe('svg');
	});
});
