# Command Palette

The Command Palette is a keyboard-first interface for quickly navigating and executing commands within NebulaKit.

## Features

- **Keyboard Shortcuts**:
  - Press `Ctrl+K` (or `Cmd+K` on Mac) to open/toggle
  - Press `Ctrl+Shift+P` to open/toggle
  - Press `Esc` to toggle open/close (including from the root page)
- **Fuzzy Search**: Filter commands by typing
- **Keyboard Navigation**: Use arrow keys to navigate, Enter to execute. The list scrolls to keep the selected command in view.
- **Quick Actions**: Navigate to any page or execute commands instantly
- **Reachable on touch**: below 768px the navbar shows a search icon button, and the
  mobile menu carries a "Search & commands" entry. The palette then shows a close
  button in place of the keyboard hints.
- **Accessible**: Full ARIA support and keyboard accessibility

## Usage

### Opening the Command Palette

1. **Keyboard**:
   - Press `Ctrl+K` (Windows/Linux) or `Cmd+K` (Mac)
   - Press `Ctrl+Shift+P`
2. **Pointer or touch**:
   - Tap the search icon in the navbar (it is icon-only below 768px, where there is no
     keyboard shortcut to show)
   - Open the mobile menu and choose **Search & commands**
3. **Toggle/Close**: Press `Escape` (opens if closed, closes if open), click outside the
   palette, or tap the close button shown on small screens

### Navigation

- **`↑` / `↓`**: Navigate between commands
- **`Enter`**: Execute selected command
- **`Escape`**: Toggle the palette (open when closed, close when open)
- **`Type`**: Filter commands by name or description

### Available Commands

The Command Palette includes the following default commands:

- **Home** (🏠): Navigate to the home page
- **Chat** (💬): Open the LLM chat interface
- **Demo** (🎯): View the drag and drop demo
- **Sign In** (🔐): Go to the login page
- **Sign Up** (✨): Create a new account

## Implementation Details

### Component Location

`src/lib/components/CommandPalette.svelte`

### Integration

The Command Palette is integrated into the main layout:

```svelte
<!-- src/routes/+layout.svelte -->
<script lang="ts">
	import CommandPalette from '$lib/components/CommandPalette.svelte';

	let showCommandPalette = false;

	onMount(() => {
		const handleKeydown = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
				e.preventDefault();
				showCommandPalette = !showCommandPalette;
			}
		};

		window.addEventListener('keydown', handleKeydown);
		return () => window.removeEventListener('keydown', handleKeydown);
	});
</script>

<CommandPalette bind:show={showCommandPalette} />
```

### Adding Custom Commands

To add new commands, edit the `commands` array in `CommandPalette.svelte`:

```typescript
const commands: Command[] = [
	{
		id: 'unique-id',
		label: 'Command Label',
		description: 'Description of what this command does',
		action: () => {
			// Your command logic here
			goto('/your-route');
		},
		icon: '🎨' // Emoji or SVG icon
	}
	// ... more commands
];
```

### Command Interface

```typescript
interface Command {
	id: string; // Unique identifier
	label: string; // Display name
	description: string; // Help text
	action: () => void; // Function to execute
	icon: string; // Visual icon (emoji or SVG)
}
```

## Styling

The Command Palette uses CSS custom properties from the theme system:

- `--color-surface`: Palette background
- `--color-border`: Border colors
- `--color-text`: Primary text
- `--color-text-secondary`: Secondary text (descriptions)
- `--color-surface-hover`: Hover state background
- `--spacing-*`: Consistent spacing scale
- `--radius-*`: Border radius scale
- `--shadow-xl`: Elevation shadow
- `--transition-fast`: Smooth animations

All colors automatically adapt to light/dark theme preferences.

## Accessibility

The Command Palette follows WCAG AA accessibility standards:

- **Keyboard Navigation**: Full keyboard support without mouse
- **ARIA Attributes**: Proper semantic markup with `role="presentation"`
- **Focus Management**: Auto-focuses search input when opened
- **Screen Reader Support**: All commands are announced properly
- **High Contrast**: All text meets minimum contrast ratios (4.5:1)

## Testing

Comprehensive test coverage (18 tests):

```bash
bunx vitest run src/lib/components/CommandPalette.test.ts
```

Tests cover:

- Rendering states (show/hide)
- Search functionality
- Keyboard navigation
- Command execution
- Accessibility attributes
- User interactions

## Future Enhancements

Potential improvements for the Command Palette:

1. **Recent Commands**: Track and prioritize recently used commands
2. **Command History**: Arrow up/down through previous searches
3. **Categories**: Group commands by category
4. **Custom Keyboard Shortcuts**: Per-command shortcuts (e.g., `Ctrl+H` for Home)
5. **Dynamic Commands**: Context-aware commands based on current page
6. **Command Palette API**: Allow other components to register commands
7. **Icons**: Replace emoji with proper icon library
8. **Search Scoring**: Implement fuzzy matching with relevance scoring

## Performance

- **Lazy Loading**: Commands are filtered reactively
- **No External Dependencies**: Built entirely in-house
- **Optimized for Cloudflare Workers**: Edge-friendly implementation
- **Minimal Bundle Size**: ~3KB gzipped

## Browser Support

- Chrome/Edge 90+
- Firefox 88+
- Safari 14+
- All modern browsers with ES6+ support

---

For questions or issues, please refer to the [main documentation](../README.md).

## Keyboard shortcuts

All shortcuts are one table in `src/lib/app-shortcuts.ts`, run by the engine in
`src/lib/ui/shortcuts.ts` (`createShortcuts`). The root layout feeds the table in and calls
`handle(event)` from one `keydown` listener.

- `Mod` is ⌘ on a Mac and Ctrl elsewhere; the `?` dialog (`ShortcutHelp`) shows the right one.
- Keys match on `event.code`, so a non-QWERTY layout works. Plain keys and chords do nothing while
  the user types in a field; `Mod` combos and rows with `allowInInput` still fire. IME composition
  never triggers a shortcut.
- `Ctrl/Cmd+K` (and `Ctrl/Cmd+Shift+P`) toggle the palette; `?` opens the help dialog; `g` then
  `h`/`d`/`c`/`m` (and `a` for admins) navigate.
- Escape closes one layer at a time. Anything that should close on Escape calls
  `pushLayer(close)` when it opens (the palette does) and releases it on close; `closeTopLayer()`
  closes only the newest. A native `<dialog>` closes itself, so the table's Escape row stands down.
  (With nothing open, Escape still opens the palette, as before.)
- The palette takes a `customCommands` prop: `{ id, label, description?, icon?, href?, action? }`
  items listed after the built-in commands.
