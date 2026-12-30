/**
 * "Would a reload lose something here?" for the new-version reload (docs/UPDATES.md).
 *
 * Three sources, so a page is safe without doing anything:
 *  1. Fields the person changed, until they are saved, reset, put back, or leave the page.
 *  2. Signs in the DOM: an open dialog, a form being sent, playing media, `data-unsaved="true"`.
 *  3. What code declares with `holdUpdate()` or `holdWhile()`, for state no element shows.
 */

type Guard = () => boolean;

const guards = new Map<string, Guard>();
const edited = new Set<HTMLElement>();
let working = 0;

/** Declare unsaved state. The same key replaces its earlier guard. Returns the release. */
export function holdUpdate(key: string, held: Guard): () => void {
	guards.set(key, held);
	return () => {
		if (guards.get(key) === held) guards.delete(key);
	};
}

/** Hold the update until `work` settles (an upload, a save made with `fetch`). */
export async function holdWhile<T>(work: Promise<T>): Promise<T> {
	working += 1;
	try {
		return await work;
	} finally {
		working -= 1;
	}
}

type Value = string | boolean | number;

/** What the field held when the person first reached it. */
let baselines = new WeakMap<HTMLElement, Value>();

function valueOf(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): Value {
	if (el instanceof HTMLInputElement) {
		if (el.type === 'checkbox' || el.type === 'radio') return el.checked;
		if (el.type === 'file') return el.files?.length ?? 0;
	}
	return el.value;
}

/** The value the markup gave it, for a field that was never focused. */
function initialOf(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): Value {
	if (el instanceof HTMLSelectElement) {
		const options = Array.from(el.options);
		return (options.find((o) => o.hasAttribute('selected')) ?? options[0])?.value ?? '';
	}
	if (el instanceof HTMLTextAreaElement) return el.defaultValue;
	if (el.type === 'checkbox' || el.type === 'radio') return el.defaultChecked;
	if (el.type === 'file') return 0;
	return el.defaultValue;
}

/**
 * True when the field differs from what it held when the person reached it. A value set by the
 * app (`bind:value`) is not the markup default, so the value at focus is the honest baseline.
 */
export function isChanged(el: HTMLElement): boolean {
	if (
		el instanceof HTMLInputElement ||
		el instanceof HTMLTextAreaElement ||
		el instanceof HTMLSelectElement
	)
		return valueOf(el) !== (baselines.get(el) ?? initialOf(el));
	// An editable region has nothing to compare with.
	return true;
}

/** Search boxes, GET forms and anything marked `data-no-guard` hold nothing worth keeping. */
function fieldOf(target: EventTarget | null): HTMLElement | null {
	if (!(target instanceof HTMLElement)) return null;
	if (target.closest('[data-no-guard], form[method="get" i], [role="search"]')) return null;
	if (target instanceof HTMLInputElement && target.type === 'search') return null;
	if (
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement
	)
		return target;
	return target.closest<HTMLElement>('[contenteditable]:not([contenteditable="false"])');
}

/** Watch a document for edits. Returns the stop. */
export function trackEdits(doc: Document): () => void {
	const onEdit = (e: Event) => {
		const field = fieldOf(e.target);
		if (field) edited.add(field);
	};
	const onReach = (e: Event) => {
		const field = fieldOf(e.target);
		if (
			(field instanceof HTMLInputElement ||
				field instanceof HTMLTextAreaElement ||
				field instanceof HTMLSelectElement) &&
			!edited.has(field) &&
			!baselines.has(field)
		)
			baselines.set(field, valueOf(field));
	};
	const onSaved = (e: Event) => {
		for (const field of edited) {
			if (!(e.target as Node).contains(field)) continue;
			edited.delete(field);
			baselines.delete(field);
		}
	};
	const events: [string, (e: Event) => void][] = [
		['focusin', onReach],
		['input', onEdit],
		['change', onEdit],
		['form:saved', onSaved],
		['reset', onSaved]
	];
	// Capture: these arrive even when a component stops them, and `form:saved` does not bubble.
	for (const [name, handler] of events) doc.addEventListener(name, handler, true);
	return () => {
		for (const [name, handler] of events) doc.removeEventListener(name, handler, true);
		edited.clear();
		baselines = new WeakMap();
	};
}

const BUSY = 'dialog[open], [data-unsaved="true"], form[data-pending], [aria-busy="true"]';

function playing(doc: Document): boolean {
	return Array.from(doc.querySelectorAll<HTMLMediaElement>('video, audio')).some(
		// A muted loop is decoration.
		(m) => !m.paused && !m.ended && !(m.muted && m.loop)
	);
}

export function isHeld(doc: Document): boolean {
	if (working > 0) return true;
	for (const field of edited) {
		if (!field.isConnected) edited.delete(field);
		else if (isChanged(field)) return true;
	}
	for (const guard of guards.values()) {
		try {
			if (guard()) return true;
		} catch {
			// A guard that throws cannot say it is safe.
			return true;
		}
	}
	return doc.querySelector(BUSY) !== null || playing(doc);
}
