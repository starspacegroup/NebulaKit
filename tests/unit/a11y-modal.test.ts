import { afterEach, describe, expect, it, vi } from 'vitest';
import { modal } from '../../src/lib/utils/a11y';

function build() {
	document.body.innerHTML = `
		<button id="opener">open</button>
		<div id="overlay"><div id="panel"><h2>Edit thing</h2>
			<button id="close">x</button><input id="field"><button id="last">save</button></div></div>`;
	const opener = document.getElementById('opener') as HTMLElement;
	opener.focus();
	const overlay = document.getElementById('overlay') as HTMLElement;
	const onClose = vi.fn();
	const action = modal(overlay, { onClose });
	return { opener, overlay, panel: document.getElementById('panel')!, onClose, action };
}
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
	el.dispatchEvent(
		new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
	);

afterEach(() => (document.body.innerHTML = ''));

describe('modal action', () => {
	it('names the panel as a modal dialog from its heading', () => {
		const { panel } = build();
		expect(panel.getAttribute('role')).toBe('dialog');
		expect(panel.getAttribute('aria-modal')).toBe('true');
		const id = panel.getAttribute('aria-labelledby')!;
		expect(document.getElementById(id)?.textContent).toBe('Edit thing');
	});

	it('moves focus to the first field, and gives it back on destroy', async () => {
		const { opener, action } = build();
		await Promise.resolve();
		expect(document.activeElement?.id).toBe('field');
		action.destroy();
		expect(document.activeElement).toBe(opener);
	});

	it('closes on Escape and on a click on the backdrop, not on the panel', () => {
		const { overlay, panel, onClose } = build();
		panel.click();
		expect(onClose).not.toHaveBeenCalled();
		overlay.click();
		expect(onClose).toHaveBeenCalledTimes(1);
		key(panel, 'Escape');
		expect(onClose).toHaveBeenCalledTimes(2);
	});

	it('keeps Tab and Shift+Tab inside the panel', () => {
		const { panel } = build();
		const last = document.getElementById('last')!;
		const first = document.getElementById('close')!;
		last.focus();
		key(last, 'Tab');
		expect(document.activeElement).toBe(first);
		key(first, 'Tab', { shiftKey: true });
		expect(document.activeElement).toBe(last);
		panel.focus();
		key(panel, 'Tab', { shiftKey: true });
		expect(document.activeElement).toBe(last);
		key(panel, 'a'); // other keys do nothing
	});

	it('swallows Tab when nothing inside can take focus, and follows an updated handler', () => {
		document.body.innerHTML = '<div id="o"><div id="p"><p>read only</p></div></div>';
		const o = document.getElementById('o')!;
		const first = vi.fn();
		const second = vi.fn();
		const action = modal(o, { onClose: first });
		const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
		o.dispatchEvent(tab);
		expect(tab.defaultPrevented).toBe(true);
		action.update({ onClose: second });
		o.click();
		expect(second).toHaveBeenCalled();
		expect(first).not.toHaveBeenCalled();
	});

	it('falls back to the overlay as the panel when it has no child', () => {
		document.body.innerHTML = '<div id="o"></div>';
		const o = document.getElementById('o')!;
		modal(o, { onClose: () => {} });
		expect(o.getAttribute('role')).toBe('dialog');
	});
});
