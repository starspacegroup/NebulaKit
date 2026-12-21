import { fireEvent, render, screen } from '@testing-library/svelte';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ShortcutHelp from './ShortcutHelp.svelte';
import {
	CHORD_TIMEOUT_MS,
	closeTopLayer,
	createShortcuts,
	detectMac,
	formatKeys,
	isTypingTarget,
	keyParts,
	matchesCombo,
	openLayerCount,
	parseCombo,
	parseKeys,
	pushLayer
} from './shortcuts';

function key(init: KeyboardEventInit & { code: string }, target?: Element): KeyboardEvent {
	const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
	if (target) Object.defineProperty(event, 'target', { value: target });
	return event;
}

describe('parsing and formatting', () => {
	it('parses modifiers, letters, digits, named keys and symbols', () => {
		expect(parseCombo('Mod+K')).toEqual({ mod: true, shift: false, alt: false, code: 'KeyK' });
		expect(parseCombo('Mod+Shift+P').shift).toBe(true);
		expect(parseCombo('Alt+1').code).toBe('Digit1');
		expect(parseCombo('Esc').code).toBe('Escape');
		expect(parseCombo('?')).toMatchObject({ shift: true, code: 'Slash' });
		expect(parseCombo('F5').code).toBe('F5');
		expect(parseCombo('Mod+/').code).toBe('Slash');
		expect(parseKeys('g h')).toHaveLength(2);
	});

	it('throws on nonsense', () => {
		expect(() => parseCombo('Hyper+K')).toThrow(/modifier/);
		expect(() => parseCombo('Mod+')).toThrow(/No key/);
		expect(() => parseCombo('Mod+Foo')).toThrow(/Unknown key/);
		expect(() => parseKeys('  ')).toThrow(/Empty/);
		expect(() => parseCombo('')).toThrow();
	});

	it('writes keys for the platform', () => {
		expect(formatKeys('Mod+K', false)).toBe('Ctrl+K');
		expect(formatKeys('Mod+K', true)).toBe('⌘K');
		expect(formatKeys('Mod+Shift+P', false)).toBe('Ctrl+Shift+P');
		expect(formatKeys('Mod+Shift+P', true)).toBe('⇧⌘P');
		expect(formatKeys('?', false)).toBe('?');
		expect(formatKeys('g h', false)).toBe('g then h');
		expect(formatKeys('Escape', true)).toBe('Esc');
		expect(formatKeys('Alt+ArrowUp'.replace('ArrowUp', 'Up'), false)).toBe('Alt+↑');
		expect(keyParts('Mod+K', false)).toEqual(['Ctrl', 'K']);
		expect(keyParts('Mod+K', true)).toEqual(['⌘K']);
		expect(keyParts('g h', false)).toEqual(['g', 'h']);
	});

	it('detects a Mac from the platform string', () => {
		expect(detectMac('MacIntel')).toBe(true);
		expect(detectMac('iPhone')).toBe(true);
		expect(detectMac('Linux x86_64')).toBe(false);
		expect(detectMac('')).toBe(false);
	});

	it('every letter and digit round-trips through parse and format (property)', () => {
		fc.assert(
			fc.property(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'.split('')), (ch) => {
				const combo = parseCombo(ch);
				expect(formatKeys(ch, false).toLowerCase()).toBe(ch);
				expect(combo.code).toMatch(/^(Key|Digit)/);
			})
		);
	});
});

describe('matching', () => {
	const modK = parseCombo('Mod+K');
	it('Mod is Cmd on a Mac and Ctrl elsewhere, and not the other one', () => {
		expect(matchesCombo(key({ code: 'KeyK', ctrlKey: true }), modK, false)).toBe(true);
		expect(matchesCombo(key({ code: 'KeyK', metaKey: true }), modK, false)).toBe(false);
		expect(matchesCombo(key({ code: 'KeyK', metaKey: true }), modK, true)).toBe(true);
		expect(matchesCombo(key({ code: 'KeyK', ctrlKey: true }), modK, true)).toBe(false);
	});
	it('matches the physical key, whatever character it types', () => {
		expect(matchesCombo(key({ code: 'KeyK', key: 'ĸ', ctrlKey: true }), modK, false)).toBe(true);
	});
	it('requires exact modifiers', () => {
		expect(matchesCombo(key({ code: 'KeyK', ctrlKey: true, shiftKey: true }), modK, false)).toBe(
			false
		);
		expect(matchesCombo(key({ code: 'KeyK', ctrlKey: true, altKey: true }), modK, false)).toBe(
			false
		);
		expect(matchesCombo(key({ code: 'KeyK' }), modK, false)).toBe(false);
	});
});

describe('typing guard', () => {
	it('knows where people type', () => {
		const input = document.createElement('input');
		const checkbox = document.createElement('input');
		checkbox.type = 'checkbox';
		const area = document.createElement('textarea');
		const div = document.createElement('div');
		const editable = document.createElement('div');
		Object.defineProperty(editable, 'isContentEditable', { value: true });
		expect(isTypingTarget(input)).toBe(true);
		expect(isTypingTarget(area)).toBe(true);
		expect(isTypingTarget(editable)).toBe(true);
		expect(isTypingTarget(checkbox)).toBe(false);
		expect(isTypingTarget(div)).toBe(false);
		expect(isTypingTarget(null)).toBe(false);
	});
});

describe('the handler', () => {
	function setup() {
		let t = 0;
		const calls: string[] = [];
		const keys = createShortcuts({ isMac: false, now: () => t });
		keys.set([
			{
				id: 'palette',
				keys: 'Mod+K',
				label: 'Palette',
				allowInInput: true,
				run: () => calls.push('palette')
			},
			{ id: 'help', keys: '?', label: 'Help', run: () => calls.push('help') },
			{ id: 'home', keys: 'g h', label: 'Home', group: 'Go', run: () => calls.push('home') },
			{ id: 'docs', keys: 'g d', label: 'Docs', group: 'Go', run: () => calls.push('docs') },
			{ id: 'off', keys: 'x', label: 'Off', enabled: () => false, run: () => calls.push('off') },
			{ id: 'hid', keys: 'z', label: 'Hidden', hidden: true, run: () => calls.push('hid') }
		]);
		return { keys, calls, tick: (ms: number) => (t += ms) };
	}

	it('runs a combo and prevents the default', () => {
		const { keys, calls } = setup();
		const e = key({ code: 'KeyK', ctrlKey: true });
		expect(keys.handle(e)?.id).toBe('palette');
		expect(e.defaultPrevented).toBe(true);
		expect(calls).toEqual(['palette']);
	});

	it('runs ? as Shift+Slash', () => {
		const { keys, calls } = setup();
		keys.handle(key({ code: 'Slash', shiftKey: true, key: '?' }));
		expect(calls).toEqual(['help']);
	});

	it('does nothing for plain keys while typing, but Mod combos still work', () => {
		const { keys, calls } = setup();
		const input = document.createElement('input');
		keys.handle(key({ code: 'Slash', shiftKey: true }, input));
		keys.handle(key({ code: 'KeyG' }, input));
		keys.handle(key({ code: 'KeyH' }, input));
		expect(calls).toEqual([]);
		keys.handle(key({ code: 'KeyK', ctrlKey: true }, input));
		expect(calls).toEqual(['palette']);
	});

	it('runs a g-then-key chord, within the timeout', () => {
		const { keys, calls, tick } = setup();
		expect(keys.handle(key({ code: 'KeyG' }))).toBeNull();
		tick(200);
		expect(keys.handle(key({ code: 'KeyD' }))?.id).toBe('docs');
		keys.handle(key({ code: 'KeyG' }));
		keys.handle(key({ code: 'KeyH' }));
		expect(calls).toEqual(['docs', 'home']);
	});

	it('drops a chord that waits too long or gets a wrong second key', () => {
		const { keys, calls, tick } = setup();
		keys.handle(key({ code: 'KeyG' }));
		tick(CHORD_TIMEOUT_MS + 1);
		keys.handle(key({ code: 'KeyH' }));
		expect(calls).toEqual([]);
		keys.handle(key({ code: 'KeyG' }));
		keys.handle(key({ code: 'KeyQ' }));
		keys.handle(key({ code: 'KeyH' }));
		expect(calls).toEqual([]);
		// a wrong second key that starts a new chord is not lost
		keys.handle(key({ code: 'KeyG' }));
		keys.handle(key({ code: 'KeyG' }));
		keys.handle(key({ code: 'KeyH' }));
		expect(calls).toEqual(['home']);
	});

	it('ignores IME composition, repeats, bare modifiers, prevented events and disabled rows', () => {
		const { keys, calls } = setup();
		keys.handle(key({ code: 'KeyK', ctrlKey: true, isComposing: true }));
		keys.handle(key({ code: 'KeyK', ctrlKey: true, repeat: true }));
		keys.handle(key({ code: 'ControlLeft', ctrlKey: true }));
		const prevented = key({ code: 'KeyK', ctrlKey: true });
		prevented.preventDefault();
		keys.handle(prevented);
		keys.handle(key({ code: 'KeyX' }));
		expect(calls).toEqual([]);
	});

	it('lists visible shortcuts by group, written for the platform', () => {
		const { keys } = setup();
		const list = keys.list();
		expect(list.map((g) => g.group)).toEqual(['General', 'Go']);
		expect(list[0].items[0]).toMatchObject({ id: 'palette', keys: 'Ctrl+K', chord: false });
		expect(list[1].items[0]).toMatchObject({ keys: 'g then h', chord: true, parts: ['g', 'h'] });
		expect(list.flatMap((g) => g.items.map((i) => i.id))).not.toContain('hid');
		const mac = createShortcuts({ isMac: true });
		mac.set([{ id: 'p', keys: 'Mod+K', label: 'P', run: () => {} }]);
		expect(mac.list()[0].items[0].keys).toBe('⌘K');
		expect(mac.isMac).toBe(true);
	});

	it('refuses duplicate ids and a key that would shadow a chord', () => {
		const keys = createShortcuts({ isMac: false });
		const run = () => {};
		expect(() =>
			keys.set([
				{ id: 'a', keys: 'a', label: 'A', run },
				{ id: 'a', keys: 'b', label: 'B', run }
			])
		).toThrow(/Duplicate/);
		expect(() =>
			keys.set([
				{ id: 'g', keys: 'g', label: 'G', run },
				{ id: 'gh', keys: 'g h', label: 'GH', run }
			])
		).toThrow(/shadows/);
	});
});

describe('escape layers', () => {
	afterEach(() => {
		while (closeTopLayer());
	});

	it('closes one layer per call, newest first', () => {
		const order: string[] = [];
		pushLayer(() => order.push('palette'));
		pushLayer(() => order.push('menu'));
		expect(openLayerCount()).toBe(2);
		expect(closeTopLayer()).toBe(true);
		expect(order).toEqual(['menu']);
		expect(closeTopLayer()).toBe(true);
		expect(order).toEqual(['menu', 'palette']);
		expect(closeTopLayer()).toBe(false);
	});

	it('an unregistered layer is not closed again', () => {
		const close = vi.fn();
		const remove = pushLayer(close);
		remove();
		remove();
		expect(closeTopLayer()).toBe(false);
		expect(close).not.toHaveBeenCalled();
	});
});

describe('ShortcutHelp', () => {
	it('lists each shortcut with its keys, and chords as separate keys', async () => {
		const keys = createShortcuts({ isMac: false });
		keys.set([
			{ id: 'p', keys: 'Mod+K', label: 'Open the palette', group: 'General', run: () => {} },
			{ id: 'h', keys: 'g h', label: 'Go home', group: 'Go to', run: () => {} }
		]);
		render(ShortcutHelp, { props: { open: true, groups: keys.list() } });
		expect(await screen.findByText('Open the palette')).toBeTruthy();
		expect(screen.getByText('Go home')).toBeTruthy();
		expect(screen.getByText('then')).toBeTruthy();
		expect(screen.getByText('Ctrl')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
	});

	it('says so when there are none', () => {
		render(ShortcutHelp, { props: { open: true, groups: [] } });
		expect(screen.getByText('No shortcuts are registered.')).toBeTruthy();
	});
});
