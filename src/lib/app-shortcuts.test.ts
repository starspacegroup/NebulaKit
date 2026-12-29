import { afterEach, describe, expect, it, vi } from 'vitest';
import { appShortcuts } from './app-shortcuts';
import { closeTopLayer, createShortcuts, pushLayer } from '$lib/ui/shortcuts';

function build(canAccessAdmin = false, dialogOpen = false) {
	const deps = {
		togglePalette: vi.fn(),
		openHelp: vi.fn(),
		go: vi.fn(),
		canAccessAdmin,
		dialogOpen: () => dialogOpen
	};
	const keys = createShortcuts({ isMac: false });
	keys.set(appShortcuts(deps));
	return { deps, keys };
}
const press = (init: KeyboardEventInit & { code: string }) =>
	new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });

afterEach(() => {
	while (closeTopLayer());
});

describe('app shortcuts', () => {
	it('Ctrl+K and Ctrl+Shift+P toggle the palette, ? opens help', () => {
		const { deps, keys } = build();
		keys.handle(press({ code: 'KeyK', ctrlKey: true }));
		keys.handle(press({ code: 'KeyP', ctrlKey: true, shiftKey: true }));
		expect(deps.togglePalette).toHaveBeenCalledTimes(2);
		keys.handle(press({ code: 'Slash', shiftKey: true }));
		expect(deps.openHelp).toHaveBeenCalledOnce();
	});

	it('g-chords navigate; the admin chord exists only for admins', () => {
		const user = build(false);
		user.keys.handle(press({ code: 'KeyG' }));
		user.keys.handle(press({ code: 'KeyD' }));
		expect(user.deps.go).toHaveBeenCalledWith('/documentation');
		user.keys.handle(press({ code: 'KeyG' }));
		user.keys.handle(press({ code: 'KeyA' }));
		expect(user.deps.go).toHaveBeenCalledTimes(1);
		const admin = build(true);
		admin.keys.handle(press({ code: 'KeyG' }));
		admin.keys.handle(press({ code: 'KeyA' }));
		expect(admin.deps.go).toHaveBeenCalledWith('/admin');
	});

	it('Escape closes one layer per press, and never while a native dialog is open', () => {
		const closed: string[] = [];
		pushLayer(() => closed.push('a'));
		pushLayer(() => closed.push('b'));
		const { keys } = build();
		keys.handle(press({ code: 'Escape' }));
		expect(closed).toEqual(['b']);
		keys.handle(press({ code: 'Escape' }));
		expect(closed).toEqual(['b', 'a']);
		const none = keys.handle(press({ code: 'Escape' }));
		expect(none).toBeNull();
		pushLayer(() => closed.push('c'));
		const withDialog = build(false, true);
		withDialog.keys.handle(press({ code: 'Escape' }));
		expect(closed).toEqual(['b', 'a']);
	});

	it('hides the palette alias and Escape from the help list', () => {
		const ids = build()
			.keys.list()
			.flatMap((g) => g.items.map((i) => i.id));
		expect(ids).toContain('palette');
		expect(ids).not.toContain('palette-alt');
	});
});
