/**
 * The app's keyboard shortcuts, as one table (docs/COMMAND_PALETTE.md). The engine is
 * `$lib/ui/shortcuts`; this file only says which keys do what here. The root layout feeds it to
 * `createShortcuts().set()`, and the "?" dialog lists exactly this table.
 */
import { closeTopLayer, openLayerCount, type Shortcut } from '$lib/ui/shortcuts';

export interface AppShortcutDeps {
	togglePalette: () => void;
	openHelp: () => void;
	go: (path: string) => void;
	canAccessAdmin: boolean;
	/** True while a native modal dialog is open; it owns Escape. */
	dialogOpen?: () => boolean;
}

export function appShortcuts(deps: AppShortcutDeps): Shortcut[] {
	const go = (path: string) => () => deps.go(path);
	return [
		{
			id: 'palette',
			keys: 'Mod+K',
			label: 'Open the command palette',
			group: 'General',
			allowInInput: true,
			run: deps.togglePalette
		},
		{
			id: 'palette-alt',
			keys: 'Mod+Shift+P',
			label: 'Open the command palette',
			hidden: true,
			allowInInput: true,
			run: deps.togglePalette
		},
		{
			id: 'help',
			keys: '?',
			label: 'Show keyboard shortcuts',
			group: 'General',
			run: deps.openHelp
		},
		{
			id: 'escape',
			keys: 'Escape',
			label: 'Close the top layer',
			group: 'General',
			allowInInput: true,
			// One layer per press: nothing to close, or a native dialog on top that closes itself.
			enabled: () => openLayerCount() > 0 && !(deps.dialogOpen?.() ?? false),
			run: () => {
				closeTopLayer();
			}
		},
		{ id: 'go-home', keys: 'g h', label: 'Go to Home', group: 'Go to', run: go('/') },
		{
			id: 'go-docs',
			keys: 'g d',
			label: 'Go to Documentation',
			group: 'Go to',
			run: go('/documentation')
		},
		{
			id: 'go-components',
			keys: 'g c',
			label: 'Go to Components',
			group: 'Go to',
			run: go('/components')
		},
		{ id: 'go-modules', keys: 'g m', label: 'Go to Modules', group: 'Go to', run: go('/modules') },
		...(deps.canAccessAdmin
			? [{ id: 'go-admin', keys: 'g a', label: 'Go to Admin', group: 'Go to', run: go('/admin') }]
			: [])
	];
}
