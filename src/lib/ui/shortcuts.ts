/**
 * Keyboard shortcuts: one table, one handler.
 *
 *   const keys = createShortcuts({ isMac: detectMac() });
 *   keys.set([
 *     { id: 'palette', keys: 'Mod+K', label: 'Open the command palette', allowInInput: true, run: open },
 *     { id: 'go-home', keys: 'g h', label: 'Go home', run: () => goto('/') },
 *     { id: 'help', keys: '?', label: 'Show shortcuts', run: showHelp }
 *   ]);
 *   window.addEventListener('keydown', (e) => keys.handle(e));
 *
 * - `Mod` is ⌘ on a Mac and Ctrl elsewhere, so one row serves both. Shown as ⌘K or Ctrl+K.
 * - Keys match on `event.code` (the physical key), so a non-QWERTY layout and Option-composed
 *   characters still work. `?` is Shift+Slash.
 * - Plain keys and chords (`g h`: press g, then h within a second) do nothing while the user is
 *   typing in a field, unless the row says `allowInInput` (Ctrl/Cmd combos usually do).
 * - IME composition never triggers a shortcut.
 * - Escape closes one layer at a time: `pushLayer(close)` while something is open, and
 *   `closeTopLayer()` closes only the newest.
 */
import { isImeComposing } from './ime';

export interface Shortcut {
	id: string;
	/** `Mod+K`, `Mod+Shift+P`, `?`, `Escape`, or a chord of steps: `g h`. */
	keys: string;
	label: string;
	/** Heading in the help dialog. */
	group?: string;
	/** Fire even when focus is in a text field. Default: only Mod/Alt combos do. */
	allowInInput?: boolean;
	/** Left out of the help dialog and `list()`. */
	hidden?: boolean;
	/** Return false to skip the row right now (e.g. Escape with nothing open). */
	enabled?: () => boolean;
	run: (event: KeyboardEvent) => void;
}

export interface Combo {
	mod: boolean;
	shift: boolean;
	alt: boolean;
	/** `KeyboardEvent.code`, e.g. `KeyK`, `Digit1`, `Slash`, `Escape`. */
	code: string;
}

const NAMED: Record<string, string> = {
	esc: 'Escape',
	escape: 'Escape',
	enter: 'Enter',
	return: 'Enter',
	space: 'Space',
	tab: 'Tab',
	up: 'ArrowUp',
	down: 'ArrowDown',
	left: 'ArrowLeft',
	right: 'ArrowRight',
	backspace: 'Backspace',
	delete: 'Delete',
	'/': 'Slash',
	',': 'Comma',
	'.': 'Period',
	';': 'Semicolon',
	'[': 'BracketLeft',
	']': 'BracketRight',
	'-': 'Minus',
	'=': 'Equal'
};

/** Shifted symbols that people write as one character: `?` is Shift+/. */
const SHIFTED: Record<string, string> = {
	'?': 'Slash',
	'!': 'Digit1',
	'<': 'Comma',
	'>': 'Period'
};

/** Parse one step like `Mod+Shift+P`, `?` or `g`. Throws on an empty or unknown key. */
export function parseCombo(step: string): Combo {
	const parts = step.split('+').map((p) => p.trim());
	const key = parts.pop() ?? '';
	const combo: Combo = { mod: false, shift: false, alt: false, code: '' };
	for (const part of parts) {
		const m = part.toLowerCase();
		if (m === 'mod' || m === 'ctrl' || m === 'cmd' || m === 'meta') combo.mod = true;
		else if (m === 'shift') combo.shift = true;
		else if (m === 'alt' || m === 'option') combo.alt = true;
		else if (m) throw new Error(`Unknown modifier "${part}" in "${step}"`);
	}
	if (!key) throw new Error(`No key in "${step}"`);
	const lower = key.toLowerCase();
	if (key in SHIFTED) {
		combo.shift = true;
		combo.code = SHIFTED[key];
	} else if (lower in NAMED) combo.code = NAMED[lower];
	else if (/^[a-z]$/.test(lower)) combo.code = `Key${lower.toUpperCase()}`;
	else if (/^[0-9]$/.test(lower)) combo.code = `Digit${lower}`;
	else if (/^f([1-9]|1[0-2])$/.test(lower)) combo.code = lower.toUpperCase();
	else throw new Error(`Unknown key "${key}" in "${step}"`);
	return combo;
}

/** The steps of a shortcut: one for a combo, several for a chord. */
export function parseKeys(keys: string): Combo[] {
	const steps = keys.trim().split(/\s+/);
	if (!steps[0]) throw new Error('Empty shortcut');
	return steps.map(parseCombo);
}

/** True on Apple platforms. Pass `navigator.platform` (or userAgent); defaults to non-Mac. */
export function detectMac(platform = typeof navigator === 'undefined' ? '' : navigator.platform) {
	return /mac|iphone|ipad|ipod/i.test(platform);
}

/** Does this key event press this combo? Modifiers must match exactly, except Shift on a symbol. */
export function matchesCombo(event: KeyboardEvent, combo: Combo, isMac: boolean): boolean {
	if (event.code !== combo.code) return false;
	const mod = isMac ? event.metaKey : event.ctrlKey;
	const strayMod = isMac ? event.ctrlKey : event.metaKey;
	if (mod !== combo.mod || strayMod) return false;
	if (event.altKey !== combo.alt) return false;
	return event.shiftKey === combo.shift;
}

const GLYPH_NAMES: Record<string, string> = {
	Escape: 'Esc',
	Slash: '/',
	Comma: ',',
	Period: '.',
	Semicolon: ';',
	BracketLeft: '[',
	BracketRight: ']',
	Minus: '-',
	Equal: '=',
	ArrowUp: '↑',
	ArrowDown: '↓',
	ArrowLeft: '←',
	ArrowRight: '→'
};

function keyName(code: string): string {
	if (code.startsWith('Key')) return code.slice(3);
	if (code.startsWith('Digit')) return code.slice(5);
	return GLYPH_NAMES[code] ?? code;
}

/** How a step is written for this platform: `⌘⇧P` on a Mac, `Ctrl+Shift+P` elsewhere, `?`. */
export function formatCombo(combo: Combo, isMac: boolean): string {
	if (combo.shift && combo.code === 'Slash' && !combo.mod && !combo.alt) return '?';
	const key = keyName(combo.code);
	if (isMac) return `${combo.alt ? '⌥' : ''}${combo.shift ? '⇧' : ''}${combo.mod ? '⌘' : ''}${key}`;
	return [combo.mod && 'Ctrl', combo.alt && 'Alt', combo.shift && 'Shift', key]
		.filter(Boolean)
		.join('+');
}

/** A whole shortcut for display: `Ctrl+K`, `g then h`. */
export function formatKeys(keys: string, isMac: boolean): string {
	const steps = parseKeys(keys);
	// Chord steps are single letters people say lowercase: "g then h".
	return steps
		.map((c) => (steps.length > 1 ? formatCombo(c, isMac).toLowerCase() : formatCombo(c, isMac)))
		.join(' then ');
}

/** The key parts for `<Kbd keys=…>`: `['Ctrl', 'K']`, or `['g', 'h']` for a chord. */
export function keyParts(keys: string, isMac: boolean): string[] {
	const steps = parseKeys(keys);
	if (steps.length > 1) return steps.map((c) => formatCombo(c, isMac).toLowerCase());
	const [c] = steps;
	if (isMac) return [formatCombo(c, true)];
	return formatCombo(c, false).split('+');
}

/** True when the event target is somewhere the user types. */
export function isTypingTarget(target: EventTarget | null): boolean {
	const el = target as HTMLElement | null;
	if (!el || typeof el.tagName !== 'string') return false;
	if (el.isContentEditable) return true;
	const tag = el.tagName;
	if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
	if (tag !== 'INPUT') return false;
	const type = (el as HTMLInputElement).type;
	return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(
		type
	);
}

/** One line of the help list. `parts` feed `<Kbd keys>`; a chord's parts are separate keys. */
export interface ShortcutRow {
	id: string;
	label: string;
	keys: string;
	parts: string[];
	chord: boolean;
}

export const CHORD_TIMEOUT_MS = 1000;

export interface ShortcutOptions {
	isMac?: boolean;
	/** Injected for tests. */
	now?: () => number;
}

export function createShortcuts(options: ShortcutOptions = {}) {
	const isMac = options.isMac ?? detectMac();
	const now = options.now ?? (() => Date.now());
	let table: { shortcut: Shortcut; steps: Combo[] }[] = [];
	let pendingAt = 0;
	let pressed: Combo[] = [];

	function set(shortcuts: Shortcut[]) {
		const seen = new Set<string>();
		const next = shortcuts.map((shortcut) => {
			if (seen.has(shortcut.id)) throw new Error(`Duplicate shortcut id "${shortcut.id}"`);
			seen.add(shortcut.id);
			return { shortcut, steps: parseKeys(shortcut.keys) };
		});
		// A single key that is also the first step of a chord would swallow the chord.
		for (const a of next) {
			for (const b of next) {
				if (a === b || a.steps.length !== 1 || b.steps.length < 2) continue;
				const [one] = a.steps;
				const [first] = b.steps;
				if (JSON.stringify(one) === JSON.stringify(first)) {
					throw new Error(`"${a.shortcut.keys}" shadows the chord "${b.shortcut.keys}"`);
				}
			}
		}
		table = next;
		pressed = [];
	}

	/** Offer a key event. Returns the shortcut it ran, or null. Calls preventDefault when it ran. */
	function handle(event: KeyboardEvent): Shortcut | null {
		if (event.defaultPrevented || event.repeat || isImeComposing(event)) return null;
		if (
			[
				'ShiftLeft',
				'ShiftRight',
				'ControlLeft',
				'ControlRight',
				'AltLeft',
				'AltRight',
				'MetaLeft',
				'MetaRight'
			].includes(event.code)
		)
			return null;
		const typing = isTypingTarget(event.target);
		const t = now();
		if (pressed.length && t - pendingAt > CHORD_TIMEOUT_MS) pressed = [];

		const candidates = (steps: Combo[], depth: number) =>
			steps.length > depth && matchesCombo(event, steps[depth], isMac);
		const allowed = (s: Shortcut, step: Combo) =>
			!typing || s.allowInInput === true || step.mod || step.alt;

		// Continue a chord in progress, else start fresh.
		const depth = pressed.length;
		let live = table.filter(({ shortcut, steps }) => {
			if (!candidates(steps, depth)) return false;
			for (let i = 0; i < depth; i++)
				if (JSON.stringify(steps[i]) !== JSON.stringify(pressed[i])) return false;
			return allowed(shortcut, steps[depth]) && (shortcut.enabled?.() ?? true);
		});
		if (!live.length && depth > 0) {
			// A wrong second key abandons the chord; the key may still start a new one.
			pressed = [];
			live = table.filter(
				({ shortcut, steps }) =>
					candidates(steps, 0) && allowed(shortcut, steps[0]) && (shortcut.enabled?.() ?? true)
			);
		}
		if (!live.length) {
			pressed = [];
			return null;
		}
		const d = pressed.length;
		const done = live.find(({ steps }) => steps.length === d + 1);
		if (done) {
			pressed = [];
			event.preventDefault();
			done.shortcut.run(event);
			return done.shortcut;
		}
		// Part-way through a chord: remember the step and wait.
		pressed = [...pressed, live[0].steps[d]];
		pendingAt = t;
		event.preventDefault();
		return null;
	}

	/** The visible shortcuts, grouped, with their keys written for this platform. */
	function list(): {
		group: string;
		items: ShortcutRow[];
	}[] {
		const groups = new Map<string, ShortcutRow[]>();
		for (const { shortcut } of table) {
			if (shortcut.hidden) continue;
			const group = shortcut.group ?? 'General';
			const items = groups.get(group) ?? [];
			items.push({
				id: shortcut.id,
				label: shortcut.label,
				keys: formatKeys(shortcut.keys, isMac),
				parts: keyParts(shortcut.keys, isMac),
				chord: parseKeys(shortcut.keys).length > 1
			});
			groups.set(group, items);
		}
		return [...groups].map(([group, items]) => ({ group, items }));
	}

	return { set, handle, list, isMac };
}

// ---- Escape closes one layer at a time -------------------------------------------------

const layers: { id: number; close: () => void }[] = [];
let layerSeq = 0;

/** Register something Escape should close (a palette, a menu). Returns the unregister function. */
export function pushLayer(close: () => void): () => void {
	layerSeq += 1;
	const id = layerSeq;
	layers.push({ id, close });
	return () => {
		const i = layers.findIndex((l) => l.id === id);
		if (i >= 0) layers.splice(i, 1);
	};
}

/** Close only the newest layer. Returns false when none was open. */
export function closeTopLayer(): boolean {
	const top = layers.pop();
	if (!top) return false;
	top.close();
	return true;
}

export function openLayerCount(): number {
	return layers.length;
}
