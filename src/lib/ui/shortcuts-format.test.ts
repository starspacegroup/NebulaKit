import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detectMac, formatCombo, matchesCombo, parseCombo, parseKeys } from './shortcuts';

describe('parseCombo', () => {
	it('accepts every modifier alias', () => {
		for (const m of ['mod', 'Ctrl', 'CMD', 'meta']) {
			expect(parseCombo(`${m}+k`)).toMatchObject({ mod: true, shift: false, alt: false });
		}
		expect(parseCombo('Option+Shift+k')).toMatchObject({ alt: true, shift: true, code: 'KeyK' });
	});

	it('rejects an unknown modifier, a missing key and an unknown key', () => {
		expect(() => parseCombo('hyper+k')).toThrow(/Unknown modifier/);
		expect(() => parseCombo('Mod+')).toThrow(/No key/);
		expect(() => parseCombo('Mod+Foo')).toThrow(/Unknown key/);
		expect(() => parseCombo('f13')).toThrow(/Unknown key/);
		expect(() => parseKeys('   ')).toThrow(/Empty shortcut/);
	});

	it('reads shifted symbols, digits and function keys', () => {
		expect(parseCombo('?')).toEqual({ mod: false, shift: true, alt: false, code: 'Slash' });
		expect(parseCombo('5').code).toBe('Digit5');
		expect(parseCombo('F12').code).toBe('F12');
		expect(parseCombo('.').code).toBe('Period');
	});
});

describe('formatCombo', () => {
	it('writes ? for Shift+/ only when nothing else is held', () => {
		expect(formatCombo(parseCombo('?'), false)).toBe('?');
		expect(formatCombo(parseCombo('Mod+?'), false)).toBe('Ctrl+Shift+/');
	});

	it('uses glyphs on a Mac and words elsewhere', () => {
		const c = parseCombo('Mod+Alt+Shift+Up');
		expect(formatCombo(c, true)).toBe('⌥⇧⌘↑');
		expect(formatCombo(c, false)).toBe('Ctrl+Alt+Shift+↑');
		expect(formatCombo(parseCombo('Escape'), false)).toBe('Esc');
		expect(formatCombo(parseCombo('5'), false)).toBe('5');
		expect(formatCombo(parseCombo('Enter'), true)).toBe('Enter');
	});

	it('round-trips: a formatted letter combo parses back to the same combo', () => {
		fc.assert(
			fc.property(
				fc.boolean(),
				fc.boolean(),
				fc.boolean(),
				fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'.split('')),
				(mod, shift, alt, k) => {
					const step = [mod && 'Mod', alt && 'Alt', shift && 'Shift', k].filter(Boolean).join('+');
					const combo = parseCombo(step);
					const text = formatCombo(combo, false);
					const back = parseCombo(text.replace('Ctrl', 'Mod'));
					expect(back).toEqual(combo);
				}
			)
		);
	});
});

describe('detectMac and matchesCombo', () => {
	it('recognises Apple platforms, and defaults to not-Mac for an unknown one', () => {
		for (const p of ['MacIntel', 'iPhone', 'iPad', 'iPod touch']) expect(detectMac(p)).toBe(true);
		for (const p of ['Linux x86_64', 'Win32', '']) expect(detectMac(p)).toBe(false);
	});

	it('needs the platform modifier, and refuses the other one as stray', () => {
		const combo = parseCombo('Mod+k');
		const ev = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { code: 'KeyK', ...init });
		expect(matchesCombo(ev({ ctrlKey: true }), combo, false)).toBe(true);
		expect(matchesCombo(ev({ metaKey: true }), combo, false)).toBe(false);
		expect(matchesCombo(ev({ metaKey: true }), combo, true)).toBe(true);
		expect(matchesCombo(ev({ metaKey: true, ctrlKey: true }), combo, true)).toBe(false);
		expect(matchesCombo(ev({ ctrlKey: true, altKey: true }), combo, false)).toBe(false);
		expect(matchesCombo(ev({ ctrlKey: true, shiftKey: true }), combo, false)).toBe(false);
		expect(matchesCombo(ev({ ctrlKey: true, code: 'KeyJ' }), combo, false)).toBe(false);
	});
});
