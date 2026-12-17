/**
 * Draft autosave for a form: what was typed survives a reload, a crash, or a failed save.
 * Built on the persisted store (`persisted.ts`).
 *
 *   <form use:draft={{ key: 'redirect-new' }}>
 *
 * Text, number, URL, email, textarea and select fields are kept. Passwords, files, hidden fields,
 * and any field named like a secret (pass, token, secret, key, otp, card, csrf) never are, and a
 * field can opt out with `data-no-draft`. The draft is dropped when the form reports
 * `form:saved` (see `guardedEnhance`) or on `reset`, and expires after 7 days.
 */
import { createPersisted, type PersistedStore } from './persisted';

export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SENSITIVE_NAME = /pass|token|secret|key|otp|card|csrf|cvc|ssn/i;
const SKIPPED_TYPES = new Set([
	'password',
	'file',
	'hidden',
	'submit',
	'button',
	'reset',
	'image',
	'checkbox',
	'radio'
]);

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export function isDraftable(el: Field): boolean {
	if (!el.name || el.disabled || 'noDraft' in el.dataset) return false;
	if (SENSITIVE_NAME.test(el.name)) return false;
	if (el instanceof HTMLInputElement && SKIPPED_TYPES.has(el.type)) return false;
	return true;
}

export function readDraft(form: HTMLFormElement): Record<string, string> {
	const out: Record<string, string> = {};
	for (const el of form.querySelectorAll<Field>('input, textarea, select')) {
		if (isDraftable(el)) out[el.name] = el.value;
	}
	return out;
}

/** True when every draftable field is still at its starting value: nothing worth keeping. */
export function isPristine(form: HTMLFormElement): boolean {
	for (const el of form.querySelectorAll<Field>('input, textarea, select')) {
		if (!isDraftable(el)) continue;
		const start =
			el instanceof HTMLSelectElement
				? (Array.from(el.options).find((o) => o.defaultSelected)?.value ??
					el.options[0]?.value ??
					'')
				: el.defaultValue;
		if (el.value !== start) return false;
	}
	return true;
}

/** Put saved values back; returns how many fields changed. Only fields that exist are touched. */
export function applyDraft(form: HTMLFormElement, fields: Record<string, string>): number {
	let n = 0;
	for (const el of form.querySelectorAll<Field>('input, textarea, select')) {
		if (!isDraftable(el) || !Object.hasOwn(fields, el.name)) continue;
		const value = fields[el.name];
		if (el instanceof HTMLSelectElement && !Array.from(el.options).some((o) => o.value === value))
			continue;
		if (el.value !== value) {
			el.value = value;
			el.dispatchEvent(new Event('input', { bubbles: true }));
			n += 1;
		}
	}
	return n;
}

export interface DraftOptions {
	/** Names this form's draft. Unique per form and per page. */
	key: string;
	/** Defaults to the real clock; tests pass their own. */
	now?: () => number;
	/** Message shown when a draft comes back. Empty string for none. */
	restoredMessage?: string;
	debounceMs?: number;
}

export function createDraftStore(
	key: string,
	debounceMs?: number,
	now = Date.now
): PersistedStore<{
	fields: Record<string, string>;
	savedAt: number;
}> {
	return createPersisted({
		key: `nebulakit-draft:${key}`,
		version: 1,
		debounceMs,
		defaults: { fields: {} as Record<string, string>, savedAt: 0 },
		validators: {
			fields: (v) =>
				typeof v === 'object' &&
				v !== null &&
				!Array.isArray(v) &&
				Object.values(v).every((x) => typeof x === 'string'),
			savedAt: (v) => typeof v === 'number' && v > 0 && now() - v < DRAFT_TTL_MS && v <= now()
		}
	});
}

/** The saved fields, or none when the draft is expired, from the future, or malformed. */
export function loadDraft(store: ReturnType<typeof createDraftStore>): Record<string, string> {
	const saved = store.load();
	return saved.savedAt > 0 ? saved.fields : {};
}

/** The Svelte action. */
export function draft(form: HTMLFormElement, options: DraftOptions) {
	const now = options.now ?? Date.now;
	const store = createDraftStore(options.key, options.debounceMs, now);
	const message = options.restoredMessage ?? 'We restored what you had typed here.';

	const fields = loadDraft(store);
	if (Object.keys(fields).length > 0 && isPristine(form)) {
		if (applyDraft(form, fields) > 0 && message) {
			const p = document.createElement('p');
			p.className = 'form-notice';
			p.setAttribute('role', 'status');
			p.textContent = message;
			form.prepend(p);
		}
	}

	const onInput = () => {
		if (isPristine(form)) store.clear();
		else store.save({ fields: readDraft(form), savedAt: now() });
	};
	const drop = () => store.clear();
	form.addEventListener('input', onInput);
	form.addEventListener('change', onInput);
	form.addEventListener('form:saved', drop);
	form.addEventListener('reset', drop);

	return {
		destroy() {
			form.removeEventListener('input', onInput);
			form.removeEventListener('change', onInput);
			form.removeEventListener('form:saved', drop);
			form.removeEventListener('reset', drop);
			store.flush();
			store.dispose();
		}
	};
}
