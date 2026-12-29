/**
 * Promise-based replacements for the browser's alert(), confirm() and prompt().
 *
 *   if (await confirmDialog({ title: 'Delete Aurora?', tone: 'danger', confirmText: 'Aurora' })) …
 *   const name = await promptDialog({ title: 'Rename', defaultValue: old }); // string | null
 *   await alertDialog('Could not reach the server.');
 *
 * One `<DialogHost />` in the root layout shows them. Requests made while one is open wait their
 * turn, so two callers never fight over a single dialog. Without a host nothing is shown and the
 * promise stays pending, so mount the host. Native dialogs block the page, cannot be styled, are
 * suppressed in iframes and by some browsers, and are unreadable by tests; these are none of those.
 */
import { writable } from 'svelte/store';

interface Base {
	title: string;
	description?: string;
	confirmLabel?: string;
	cancelLabel?: string;
	/** `danger` styles the confirm button as destructive. */
	tone?: 'default' | 'danger';
}

export interface ConfirmOptions extends Base {
	/** The user must type this exactly before Confirm is enabled (GitHub-style "type the name"). */
	confirmText?: string;
}

export interface PromptOptions extends Base {
	label?: string;
	placeholder?: string;
	defaultValue?: string;
	/** An error message for a value, or '' when it is fine. Confirm stays off while one shows. */
	validate?: (value: string) => string;
}

export type AlertOptions = Pick<Base, 'title' | 'description' | 'confirmLabel' | 'tone'>;

export type DialogRequest = (
	| ({ kind: 'confirm' } & ConfirmOptions)
	| ({ kind: 'prompt' } & PromptOptions)
	| ({ kind: 'alert' } & AlertOptions)
) & { id: number; resolve: (value: boolean | string | null | undefined) => void };

/** The dialog on screen, or null. Read by `DialogHost`. */
export const activeDialog = writable<DialogRequest | null>(null);

let seq = 0;
let current: DialogRequest | null = null;
const waiting: DialogRequest[] = [];

function show(request: DialogRequest) {
	current = request;
	activeDialog.set(request);
}

function enqueue<T extends boolean | string | null | undefined>(
	build: (resolve: (v: T) => void, id: number) => DialogRequest
): Promise<T> {
	return new Promise<T>((resolve) => {
		seq += 1;
		const request = build(resolve, seq);
		if (current) waiting.push(request);
		else show(request);
	});
}

/** Called by the host with the user's answer; resolves the caller and shows the next request. */
export function settleDialog(value: boolean | string | null | undefined): void {
	const done = current;
	if (!done) return;
	current = null;
	activeDialog.set(null);
	done.resolve(value);
	const next = waiting.shift();
	if (next) show(next);
}

/** Drop everything, answering as if cancelled. For tests and sign-out. */
export function resetDialogs(): void {
	const all = [...(current ? [current] : []), ...waiting];
	current = null;
	waiting.length = 0;
	activeDialog.set(null);
	for (const r of all)
		r.resolve(r.kind === 'confirm' ? false : r.kind === 'prompt' ? null : undefined);
}

const opts = <T extends { title: string }>(o: string | T): T =>
	typeof o === 'string' ? ({ title: o } as T) : o;

/** Resolves true on Confirm, false on Cancel or Escape. */
export function confirmDialog(options: string | ConfirmOptions): Promise<boolean> {
	return enqueue<boolean>(
		(resolve, id) => ({ ...opts(options), kind: 'confirm', id, resolve }) as DialogRequest
	);
}

/** Resolves the typed text on Confirm, null on Cancel or Escape. */
export function promptDialog(options: string | PromptOptions): Promise<string | null> {
	return enqueue<string | null>(
		(resolve, id) => ({ ...opts(options), kind: 'prompt', id, resolve }) as DialogRequest
	);
}

/** Resolves when the user acknowledges it. */
export function alertDialog(options: string | AlertOptions): Promise<void> {
	return enqueue<undefined>(
		(resolve, id) => ({ ...opts(options), kind: 'alert', id, resolve }) as DialogRequest
	);
}

/** True when `typed` satisfies a type-to-confirm requirement. Case-sensitive, trimmed. */
export function confirmTextMatches(required: string | undefined, typed: string): boolean {
	return !required || typed.trim() === required;
}
