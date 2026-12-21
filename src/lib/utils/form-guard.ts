/**
 * Form guards for admin forms:
 *  - one submit at a time (a double click or a second Enter does nothing),
 *  - submit buttons are disabled while it runs and come back after,
 *  - a network or server failure shows a plain notice and keeps what was typed,
 *  - an optional confirmation before a destructive action (a dialog, never `window.confirm`),
 *  - Back never brings a form back stuck in "saving".
 *
 *   <form method="POST" use:enhance={guardedEnhance()}>
 *   <button formaction="?/delete">…  with  guardedEnhance({ confirm: ({ submitter }) => … })
 *   <form method="POST" use:guardNative>          (a form that posts with a full page load)
 */
import type { SubmitFunction } from '@sveltejs/kit';
import { confirmDialog, type ConfirmOptions } from '$lib/ui/dialogs';

const NOTICE_CLASS = 'form-notice';
const BUTTONS = 'button:not([type="button"]):not([type="reset"]), input[type="submit"]';

export const NETWORK_MESSAGE =
	'We could not reach the server. Check your connection and try again. Nothing you typed was lost.';
export const SERVER_MESSAGE = 'Something went wrong on our side. Please try again in a moment.';

export function isPending(form: HTMLFormElement): boolean {
	return form.dataset.pending === '1';
}

export function setPending(form: HTMLFormElement, pending: boolean): void {
	if (pending) {
		form.dataset.pending = '1';
		form.setAttribute('aria-busy', 'true');
	} else {
		delete form.dataset.pending;
		form.removeAttribute('aria-busy');
	}
	for (const el of form.querySelectorAll<HTMLButtonElement | HTMLInputElement>(BUTTONS)) {
		if (pending) {
			// A button that was already disabled stays disabled afterwards.
			if (el.disabled) el.dataset.wasDisabled = '1';
			else el.disabled = true;
		} else if (el.dataset.wasDisabled) {
			delete el.dataset.wasDisabled;
		} else {
			el.disabled = false;
		}
	}
}

export function clearNotice(form: HTMLFormElement): void {
	form.querySelector(`.${NOTICE_CLASS}`)?.remove();
}

/** Put a message at the top of the form, read out by screen readers. */
export function showNotice(form: HTMLFormElement, message: string): void {
	clearNotice(form);
	const p = document.createElement('p');
	p.className = NOTICE_CLASS;
	p.setAttribute('role', 'alert');
	p.textContent = message;
	form.prepend(p);
	p.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
}

export type ConfirmSpec = string | ConfirmOptions;

export interface GuardOptions {
	/**
	 * Ask first; cancelling cancels the submit. A function can look at which button was pressed
	 * and return nothing to skip the question.
	 */
	confirm?: ConfirmSpec | ((ctx: { submitter: HTMLElement | null }) => ConfirmSpec | undefined);
	/** Called after the result has been applied. */
	onDone?: () => void;
}

async function asked(
	spec: GuardOptions['confirm'],
	submitter: HTMLElement | null | undefined
): Promise<boolean> {
	const resolved = typeof spec === 'function' ? spec({ submitter: submitter ?? null }) : spec;
	if (!resolved) return true;
	const options: ConfirmOptions =
		typeof resolved === 'string' ? { title: resolved, tone: 'danger' } : resolved;
	return confirmDialog(options);
}

/** For `use:enhance`. */
export function guardedEnhance(options: GuardOptions = {}): SubmitFunction {
	return async ({ formElement, submitter, cancel }) => {
		if (isPending(formElement)) {
			cancel();
			return;
		}
		// Mark busy while the question is open too, so a second press cannot ask again.
		setPending(formElement, true);
		if (!(await asked(options.confirm, submitter))) {
			setPending(formElement, false);
			cancel();
			return;
		}
		clearNotice(formElement);
		return async ({ result, update }) => {
			try {
				if (result.type === 'error') {
					showNotice(formElement, navigator.onLine === false ? NETWORK_MESSAGE : SERVER_MESSAGE);
					return;
				}
				await update();
				if (result.type === 'success' || result.type === 'redirect') {
					// Lets a draft of this form be thrown away: it has been sent.
					formElement.dispatchEvent(new CustomEvent('form:saved'));
				}
				options.onDone?.();
			} finally {
				setPending(formElement, false);
			}
		};
	};
}

/** A Svelte action for a form that posts with a full page load. */
export function guardNative(form: HTMLFormElement, options: GuardOptions = {}) {
	let opts = options;
	const onSubmit = (event: SubmitEvent) => {
		if (event.defaultPrevented) return;
		if (isPending(form)) {
			event.preventDefault();
			return;
		}
		if (opts.confirm) {
			// A dialog is asynchronous: stop this submit, ask, then submit again if agreed.
			event.preventDefault();
			setPending(form, true);
			void asked(opts.confirm, event.submitter).then((ok) => {
				setPending(form, false);
				if (!ok) return;
				const saved = opts.confirm;
				opts = { ...opts, confirm: undefined };
				form.requestSubmit(event.submitter);
				opts = { ...opts, confirm: saved };
			});
			return;
		}
		// After the browser has read the form: disabling first would drop the button's value.
		setTimeout(() => {
			if (!event.defaultPrevented) setPending(form, true);
		}, 0);
	};
	// Back/forward can restore this page from memory with the buttons still disabled.
	const onShow = (event: PageTransitionEvent) => {
		if (event.persisted) setPending(form, false);
	};
	form.addEventListener('submit', onSubmit);
	window.addEventListener('pageshow', onShow);
	return {
		update(next: GuardOptions = {}) {
			opts = next;
		},
		destroy() {
			form.removeEventListener('submit', onSubmit);
			window.removeEventListener('pageshow', onShow);
		}
	};
}
