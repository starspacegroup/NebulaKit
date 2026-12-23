import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { holdUpdate, holdWhile, isChanged, isHeld, trackEdits } from '$lib/updates/guards';

let stop: () => void;
beforeEach(() => {
	document.body.innerHTML = '';
	stop = trackEdits(document);
});
afterEach(() => stop());

function add<T extends HTMLElement = HTMLElement>(html: string, selector: string): T {
	document.body.innerHTML = html;
	return document.querySelector<T>(selector)!;
}
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
	el.value = value;
	el.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('edited fields', () => {
	it('holds for exactly as long as the text differs from where it started', () => {
		fc.assert(
			fc.property(fc.stringMatching(/^[a-z ]{0,8}$/), (value) => {
				const input = add<HTMLInputElement>('<input value="abc">', 'input');
				type(input, value);
				expect(isHeld(document)).toBe(value !== 'abc');
			})
		);
	});

	it('compares with what the field held when the person reached it, not the markup', () => {
		const input = add<HTMLInputElement>('<input>', 'input');
		input.value = 'from the server'; // as `bind:value` does
		input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
		type(input, '');
		expect(isHeld(document)).toBe(true);
		type(input, 'from the server');
		expect(isHeld(document)).toBe(false);
	});

	it('forgets a field that has left the page', () => {
		type(add<HTMLTextAreaElement>('<textarea></textarea>', 'textarea'), 'draft');
		expect(isHeld(document)).toBe(true);
		document.body.innerHTML = '';
		expect(isHeld(document)).toBe(false);
	});

	it('forgets the fields of a form that was saved or reset, and only those', () => {
		document.body.innerHTML = '<form><input name="a"></form><input name="b">';
		const [a, b] = Array.from(document.querySelectorAll('input'));
		type(a, 'x');
		a.form!.dispatchEvent(new CustomEvent('form:saved'));
		expect(isHeld(document)).toBe(false);
		type(a, 'y');
		type(b, 'z');
		a.form!.dispatchEvent(new Event('reset', { bubbles: true }));
		expect(isHeld(document)).toBe(true);
	});

	it('ignores search boxes, GET forms and opted-out fields', () => {
		for (const html of [
			'<input type="search">',
			'<form method="get"><input></form>',
			'<div role="search"><input></div>',
			'<div data-no-guard><input></div>'
		]) {
			type(add<HTMLInputElement>(html, 'input'), 'q');
			expect(isHeld(document), html).toBe(false);
		}
	});

	it('holds for an editable region, and ignores events from other elements', () => {
		const region = add('<div contenteditable="true"><p>hi</p></div>', 'p');
		region.dispatchEvent(new Event('input', { bubbles: true }));
		expect(isHeld(document)).toBe(true);
		const button = add('<button>go</button>', 'button');
		button.dispatchEvent(new Event('change', { bubbles: true }));
		document.dispatchEvent(new Event('change'));
		expect(isHeld(document)).toBe(false);
	});

	it('reads checkboxes, selects and file inputs', () => {
		const box = add<HTMLInputElement>('<input type="checkbox">', 'input');
		expect(isChanged(box)).toBe(false);
		box.checked = true;
		expect(isChanged(box)).toBe(true);
		const select = add<HTMLSelectElement>(
			'<select><option value="1">1</option><option value="2" selected>2</option></select>',
			'select'
		);
		expect(isChanged(select)).toBe(false);
		select.value = '1';
		expect(isChanged(select)).toBe(true);
		expect(isChanged(add<HTMLSelectElement>('<select></select>', 'select'))).toBe(false);
		expect(isChanged(add<HTMLInputElement>('<input type="file">', 'input'))).toBe(false);
	});
});

describe('signs in the page', () => {
	it('holds for an open dialog, unsaved marks and work in flight', () => {
		for (const html of [
			'<dialog open></dialog>',
			'<div data-unsaved="true"></div>',
			'<form data-pending="1"></form>',
			'<div aria-busy="true"></div>'
		]) {
			document.body.innerHTML = html;
			expect(isHeld(document), html).toBe(true);
		}
		document.body.innerHTML = '<div data-unsaved="false"></div><dialog></dialog>';
		expect(isHeld(document)).toBe(false);
	});

	it('holds while media plays, but not for a muted loop', () => {
		const video = add<HTMLVideoElement>('<video></video>', 'video');
		expect(isHeld(document)).toBe(false);
		Object.defineProperty(video, 'paused', { value: false });
		Object.defineProperty(video, 'ended', { value: false });
		expect(isHeld(document)).toBe(true);
		video.muted = true;
		video.loop = true;
		expect(isHeld(document)).toBe(false);
	});
});

describe('declared by code', () => {
	it('asks each guard, replaces by key, and releases only its own', () => {
		const first = holdUpdate('k', () => true);
		expect(isHeld(document)).toBe(true);
		const second = holdUpdate('k', () => false);
		first();
		expect(isHeld(document)).toBe(false);
		second();
	});

	it('treats a guard that throws as holding', () => {
		const release = holdUpdate('boom', () => {
			throw new Error('no');
		});
		expect(isHeld(document)).toBe(true);
		release();
		expect(isHeld(document)).toBe(false);
	});

	it('holds until the work settles, also when it fails', async () => {
		let fail!: (e: Error) => void;
		const held = holdWhile(new Promise((_, reject) => (fail = reject)));
		expect(isHeld(document)).toBe(true);
		fail(new Error('upload failed'));
		await expect(held).rejects.toThrow('upload failed');
		expect(isHeld(document)).toBe(false);
	});
});
