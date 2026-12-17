import { beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
	DRAFT_TTL_MS,
	applyDraft,
	createDraftStore,
	draft,
	isDraftable,
	isPristine,
	loadDraft,
	readDraft
} from './form-draft';

const html = `<form>
	<input name="title" value="">
	<textarea name="body"></textarea>
	<select name="kind"><option value="a" selected>A</option><option value="b">B</option></select>
	<input name="password" type="password">
	<input name="api_token" type="text">
	<input name="secretish" data-no-draft>
	<input name="agree" type="checkbox">
	<input name="h" type="hidden" value="x">
	<input name="gone" disabled>
	<input type="text">
</form>`;
const mk = () => {
	document.body.innerHTML = html;
	return document.querySelector('form') as HTMLFormElement;
};
const type = (form: HTMLFormElement, name: string, value: string) => {
	const el = form.elements.namedItem(name) as HTMLInputElement;
	el.value = value;
	el.dispatchEvent(new Event('input', { bubbles: true }));
};

beforeEach(() => localStorage.clear());

describe('draft fields', () => {
	it('keeps plain fields and drops secrets, hidden, files, unnamed and opted out', () => {
		const form = mk();
		type(form, 'title', 'T');
		type(form, 'password', 'p');
		type(form, 'api_token', 't');
		expect(readDraft(form)).toEqual({ title: 'T', body: '', kind: 'a' });
		expect(isDraftable(form.elements.namedItem('agree') as HTMLInputElement)).toBe(false);
	});
	it('knows when nothing has been typed', () => {
		const form = mk();
		expect(isPristine(form)).toBe(true);
		type(form, 'password', 'p'); // not drafted, does not count
		expect(isPristine(form)).toBe(true);
		type(form, 'title', 'x');
		expect(isPristine(form)).toBe(false);
	});
	it('applies a draft, skipping unknown fields and select values that do not exist', () => {
		const form = mk();
		const n = applyDraft(form, { title: 'T', kind: 'zzz', nope: 'x', password: 'leak', body: 'B' });
		expect(n).toBe(2);
		expect((form.elements.namedItem('password') as HTMLInputElement).value).toBe('');
		expect((form.elements.namedItem('kind') as HTMLSelectElement).value).toBe('a');
	});
});

describe('draft action', () => {
	it('saves what is typed and restores it into a fresh form, with a notice', () => {
		vi.useFakeTimers();
		let form = mk();
		let a = draft(form, { key: 'k', debounceMs: 10 });
		type(form, 'title', 'Hello');
		type(form, 'kind', 'b');
		vi.advanceTimersByTime(20);
		a.destroy();

		form = mk();
		a = draft(form, { key: 'k' });
		expect((form.elements.namedItem('title') as HTMLInputElement).value).toBe('Hello');
		expect((form.elements.namedItem('kind') as HTMLSelectElement).value).toBe('b');
		expect(form.querySelector('.form-notice')?.textContent).toContain('restored');
		a.destroy();
		vi.useRealTimers();
	});

	it('flushes a pending save on destroy', () => {
		const form = mk();
		const a = draft(form, { key: 'k' });
		type(form, 'title', 'Quick');
		a.destroy();
		expect(localStorage.getItem('nebulakit-draft:k')).toContain('Quick');
	});

	it('does not overwrite a form the server filled in, and can stay silent', () => {
		let form = mk();
		let a = draft(form, { key: 'k' });
		type(form, 'title', 'Old');
		a.destroy();
		form = mk();
		(form.elements.namedItem('title') as HTMLInputElement).defaultValue = 'Server';
		(form.elements.namedItem('title') as HTMLInputElement).value = 'Edited';
		a = draft(form, { key: 'k' });
		expect((form.elements.namedItem('title') as HTMLInputElement).value).toBe('Edited');
		a.destroy();

		form = mk();
		a = draft(form, { key: 'k', restoredMessage: '' });
		expect(form.querySelector('.form-notice')).toBeNull();
		a.destroy();
	});

	it('drops the draft on saved, on reset, and when the form goes back to its start', () => {
		for (const how of ['saved', 'reset', 'pristine']) {
			localStorage.clear();
			const form = mk();
			const a = draft(form, { key: 'k' });
			type(form, 'title', 'x');
			a.destroy();
			expect(localStorage.getItem('nebulakit-draft:k')).not.toBeNull();
			const form2 = mk();
			const b = draft(form2, { key: 'k' });
			if (how === 'saved') form2.dispatchEvent(new Event('form:saved'));
			if (how === 'reset') form2.dispatchEvent(new Event('reset'));
			if (how === 'pristine') {
				type(form2, 'title', '');
				type(form2, 'body', '');
			}
			b.destroy();
			expect(localStorage.getItem('nebulakit-draft:k')).toBeNull();
		}
	});

	it('forgets drafts older than a week or from the future, and malformed ones', () => {
		const now = 1_000_000_000_000;
		const put = (v: unknown) =>
			localStorage.setItem('nebulakit-draft:z', JSON.stringify({ v: 1, data: v }));
		put({ fields: { a: 'x' }, savedAt: now - DRAFT_TTL_MS - 1 });
		expect(loadDraft(createDraftStore('z', 0, () => now))).toEqual({});
		put({ fields: { a: 'x' }, savedAt: now + 5 });
		expect(loadDraft(createDraftStore('z', 0, () => now))).toEqual({});
		put({ fields: { a: 'x' }, savedAt: now - 5 });
		expect(loadDraft(createDraftStore('z', 0, () => now))).toEqual({ a: 'x' });
		put({ fields: ['x'], savedAt: now - 5 });
		expect(loadDraft(createDraftStore('z', 0, () => now))).toEqual({});
		put({ fields: { a: 1 }, savedAt: now - 5 });
		expect(loadDraft(createDraftStore('z', 0, () => now))).toEqual({});
	});

	it('property: a restored draft never contains a sensitive or hidden field', () => {
		fc.assert(
			fc.property(fc.dictionary(fc.string(), fc.string()), (fields) => {
				const form = mk();
				applyDraft(form, fields);
				for (const name of ['password', 'api_token', 'secretish', 'h', 'agree']) {
					const el = form.elements.namedItem(name) as HTMLInputElement;
					expect(el.value === '' || el.value === 'x' || el.value === 'on').toBe(true);
					if (name !== 'h' && name !== 'agree') expect(el.value).toBe('');
				}
			})
		);
	});
});
