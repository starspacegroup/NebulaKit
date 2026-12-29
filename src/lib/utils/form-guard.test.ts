import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const confirmDialog = vi.fn(async (_o: unknown) => true);
vi.mock('$lib/ui/dialogs', () => ({ confirmDialog: (o: unknown) => confirmDialog(o) }));

import {
	NETWORK_MESSAGE,
	SERVER_MESSAGE,
	clearNotice,
	guardNative,
	guardedEnhance,
	isPending,
	setPending,
	showNotice
} from './form-guard';

function makeForm() {
	document.body.innerHTML = `<form><input name="a" value="typed"><button id="save" type="submit">Save</button>
		<button id="off" type="submit" disabled>Off</button><button id="x" type="button">x</button></form>`;
	return document.querySelector('form') as HTMLFormElement;
}

beforeEach(() => confirmDialog.mockReset().mockResolvedValue(true));
afterEach(() => vi.restoreAllMocks());

describe('pending state', () => {
	it('disables submit buttons, restores them, and keeps already-disabled ones disabled', () => {
		const form = makeForm();
		setPending(form, true);
		expect(isPending(form)).toBe(true);
		expect(form.getAttribute('aria-busy')).toBe('true');
		expect((form.querySelector('#save') as HTMLButtonElement).disabled).toBe(true);
		expect((form.querySelector('#x') as HTMLButtonElement).disabled).toBe(false);
		setPending(form, false);
		expect(isPending(form)).toBe(false);
		expect(form.hasAttribute('aria-busy')).toBe(false);
		expect((form.querySelector('#save') as HTMLButtonElement).disabled).toBe(false);
		expect((form.querySelector('#off') as HTMLButtonElement).disabled).toBe(true);
	});
	it('shows one notice at a time and clears it', () => {
		const form = makeForm();
		showNotice(form, 'one');
		showNotice(form, 'two');
		expect(form.querySelectorAll('.form-notice')).toHaveLength(1);
		expect(form.querySelector('.form-notice')?.textContent).toBe('two');
		clearNotice(form);
		expect(form.querySelector('.form-notice')).toBeNull();
	});
});

describe('guardedEnhance', () => {
	const run = async (
		opts: Parameters<typeof guardedEnhance>[0],
		form: HTMLFormElement,
		submitter: HTMLElement | null = null
	) => {
		const cancel = vi.fn();
		const after = await guardedEnhance(opts)({ formElement: form, submitter, cancel } as never);
		return { cancel, after: after as (a: unknown) => Promise<void> };
	};

	it('cancels a second submit while one is running', async () => {
		const form = makeForm();
		const first = await run({}, form);
		expect(first.cancel).not.toHaveBeenCalled();
		const second = await run({}, form);
		expect(second.cancel).toHaveBeenCalled();
	});

	it('keeps typed values and shows a notice when the request errors', async () => {
		const form = makeForm();
		const { after } = await run({}, form);
		const update = vi.fn();
		await after({ result: { type: 'error' }, update });
		expect(update).not.toHaveBeenCalled();
		expect(form.querySelector('.form-notice')?.textContent).toBe(SERVER_MESSAGE);
		expect((form.querySelector('input') as HTMLInputElement).value).toBe('typed');
		expect(isPending(form)).toBe(false);
	});

	it('says the connection is the problem when offline', async () => {
		const form = makeForm();
		vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
		const { after } = await run({}, form);
		await after({ result: { type: 'error' }, update: vi.fn() });
		expect(form.querySelector('.form-notice')?.textContent).toBe(NETWORK_MESSAGE);
	});

	it('applies the result, announces form:saved on success, and calls onDone', async () => {
		const form = makeForm();
		const saved = vi.fn();
		form.addEventListener('form:saved', saved);
		const onDone = vi.fn();
		const { after } = await run({ onDone }, form);
		const update = vi.fn();
		await after({ result: { type: 'success' }, update });
		expect(update).toHaveBeenCalled();
		expect(saved).toHaveBeenCalled();
		expect(onDone).toHaveBeenCalled();
		await (await run({}, form)).after({ result: { type: 'failure' }, update });
		expect(saved).toHaveBeenCalledTimes(1);
	});

	it('asks first and cancels when declined', async () => {
		const form = makeForm();
		confirmDialog.mockResolvedValue(false);
		const { cancel, after } = await run({ confirm: 'Delete it?' }, form);
		expect(confirmDialog).toHaveBeenCalledWith({ title: 'Delete it?', tone: 'danger' });
		expect(cancel).toHaveBeenCalled();
		expect(after).toBeUndefined();
		expect(isPending(form)).toBe(false);
	});

	it('lets the question depend on the pressed button, and accepts full options', async () => {
		const form = makeForm();
		const del = form.querySelector('#save') as HTMLElement;
		const confirm = ({ submitter }: { submitter: HTMLElement | null }) =>
			submitter?.id === 'save' ? { title: 'Sure?', confirmLabel: 'Delete' } : undefined;
		await run({ confirm }, form, del);
		expect(confirmDialog).toHaveBeenCalledWith({ title: 'Sure?', confirmLabel: 'Delete' });
		const form2 = makeForm();
		confirmDialog.mockClear();
		const { cancel } = await run({ confirm }, form2, null);
		expect(confirmDialog).not.toHaveBeenCalled();
		expect(cancel).not.toHaveBeenCalled();
	});
});

describe('guardNative', () => {
	it('blocks a second submit while pending and clears pending on bfcache restore', async () => {
		vi.useFakeTimers();
		const form = makeForm();
		const action = guardNative(form);
		form.addEventListener('submit', (e) => e.preventDefault(), { once: true });
		const first = new Event('submit', { cancelable: true });
		// Not defaultPrevented at guard time: guard registered first.
		form.dispatchEvent(first);
		expect(isPending(form)).toBe(false);
		setPending(form, true);
		const second = new Event('submit', { cancelable: true });
		form.dispatchEvent(second);
		expect(second.defaultPrevented).toBe(true);
		window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
		expect(isPending(form)).toBe(true);
		window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
		expect(isPending(form)).toBe(false);
		action.destroy();
		vi.useRealTimers();
	});

	it('goes pending after the browser has read the form', () => {
		vi.useFakeTimers();
		const form = makeForm();
		const action = guardNative(form);
		form.dispatchEvent(new Event('submit', { cancelable: true }));
		expect(isPending(form)).toBe(false);
		vi.runAllTimers();
		expect(isPending(form)).toBe(true);
		action.update({});
		action.destroy();
		vi.useRealTimers();
	});

	it('asks first, then submits again when agreed', async () => {
		const form = makeForm();
		const requestSubmit = vi.fn();
		form.requestSubmit = requestSubmit;
		const action = guardNative(form, { confirm: 'Sure?' });
		const ev = new Event('submit', { cancelable: true });
		form.dispatchEvent(ev);
		expect(ev.defaultPrevented).toBe(true);
		await vi.waitFor(() => expect(requestSubmit).toHaveBeenCalled());
		expect(isPending(form)).toBe(false);

		confirmDialog.mockResolvedValue(false);
		requestSubmit.mockClear();
		form.dispatchEvent(new Event('submit', { cancelable: true }));
		await vi.waitFor(() => expect(confirmDialog).toHaveBeenCalledTimes(2));
		await Promise.resolve();
		expect(requestSubmit).not.toHaveBeenCalled();
		action.destroy();
	});

	it('ignores a submit another handler already cancelled', () => {
		const form = makeForm();
		form.addEventListener('submit', (e) => e.preventDefault());
		const action = guardNative(form, { confirm: 'x' });
		form.dispatchEvent(new Event('submit', { cancelable: true }));
		expect(confirmDialog).not.toHaveBeenCalled();
		action.destroy();
	});
});
