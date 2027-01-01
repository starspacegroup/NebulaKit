/**
 * Every `svelte-ignore` in src/, with how many and why. tests/unit/a11y-static.test.ts
 * fails on a comment that is not listed here, on a count that no longer matches, and on
 * an entry whose file is gone. `bun run check` runs svelte-check with --fail-on-warnings,
 * so a warning that is not ignored here fails the build.
 *
 * The compiler's a11y rules look at one element at a time. Each reason below says what
 * makes the markup accessible anyway. Prefer a fix to an entry.
 */
export interface IgnoreEntry {
	count: number;
	reason: string;
}

const SCROLL =
	'A scrollable region must be keyboard-focusable (WCAG 2.1.1, axe scrollable-region-focusable), so a role="region" with a name takes tabindex="0" on purpose.';
const KEYS =
	'A composite widget (WAI-ARIA authoring practices) handles arrow, Home, End and Escape keys on its container; each item is a real focusable element.';
const STATE =
	'Svelte 5 reports a $state seeded from a prop. The page wants only the first value, and edits stay local until saved; a $derived would discard them on reload.';

export const SVELTE_IGNORES: Record<string, IgnoreEntry> = {
	'src/lib/components/RichTextEditor.svelte': {
		count: 1,
		reason:
			'The container only receives drop and paste events for the contenteditable editor TipTap mounts inside it; it is not a control itself, and the editable node inside carries the role.'
	},
	'src/lib/ui/ScrollArea.svelte': { count: 1, reason: SCROLL },
	'src/lib/modules/settings/NotificationPreferences.svelte': { count: 1, reason: SCROLL },
	'src/lib/modules/marketing/ComparisonTable.svelte': { count: 1, reason: SCROLL },
	'src/lib/modules/data/AuditLog.svelte': { count: 1, reason: SCROLL },
	'src/routes/admin/sign-ins/+page.svelte': { count: 2, reason: SCROLL },
	'src/routes/admin/orders/[id]/+page.svelte': { count: 2, reason: SCROLL },
	'src/lib/ui/Carousel.svelte': {
		count: 1,
		reason:
			'The track is a focusable scroller (role="group" with a name): arrow keys move between slides and the slides are announced with their position.'
	},
	'src/lib/ui/Sidebar.svelte': {
		count: 1,
		reason: 'The <nav> handles arrow keys for roving focus between its links (' + KEYS + ')'
	},
	'src/lib/ui/NavigationMenu.svelte': {
		count: 1,
		reason: 'The panel closes on Escape and returns focus to its trigger. ' + KEYS
	},
	'src/lib/ui/Resizable.svelte': {
		count: 1,
		reason:
			'The handle is the WAI-ARIA window splitter: role="separator" with tabindex="0", aria-valuenow, and arrow-key resizing.'
	},
	'src/lib/modules/marketing/TestimonialCarousel.svelte': {
		count: 1,
		reason:
			'The section only pauses rotation while the pointer or focus is inside it; its controls are native buttons, so every action has a keyboard path.'
	},
	'src/lib/modules/shell/UserMenu.svelte': {
		count: 1,
		reason: 'A menu popup: arrow-key navigation lives on the role="menu" container. ' + KEYS
	},
	'src/lib/modules/shell/NotificationCenter.svelte': {
		count: 1,
		reason: 'The list handles arrow-key movement between notification rows. ' + KEYS
	},
	'src/lib/modules/shell/Toolbar.svelte': {
		count: 2,
		reason: 'A role="toolbar" and its menu use a roving tabindex with arrow keys. ' + KEYS
	},
	'src/lib/modules/data/FilterBar.svelte': {
		count: 1,
		reason: 'A form that closes on Escape; its fields are native controls.'
	},
	'src/lib/modules/data/CalendarSchedule.svelte': {
		count: 1,
		reason: 'A role="grid" date grid with arrow-key movement between cells. ' + KEYS
	},
	'src/lib/modules/data/KanbanBoard.svelte': {
		count: 1,
		reason: 'A form that closes on Escape; its fields are native controls.'
	},
	'src/lib/modules/data/DataGrid.svelte': {
		count: 8,
		reason:
			'The table sets explicit table roles because the grid restyles table elements with display: block/flex, which removes their implicit roles in some browsers; the region is a focusable scroller. ' +
			SCROLL
	},
	'src/lib/modules/data/FileManager.svelte': {
		count: 2,
		reason: 'A file list with arrow-key selection and a form that closes on Escape. ' + KEYS
	},
	'src/lib/modules/data/TreeView.svelte': {
		count: 2,
		reason:
			'role="tree" with arrow-key movement and a click handler on treeitem rows whose key handling sits on the tree. ' +
			KEYS
	},
	'src/lib/modules/commerce/ProductGallery.svelte': {
		count: 1,
		reason: 'The gallery section handles arrow keys for its thumbnails. ' + KEYS
	},
	'src/lib/modules/commerce/StatusPage.svelte': {
		count: 2,
		reason:
			'The day strip is a focusable list with arrow-key day selection (onKey). The click and hover handlers on each day are a pointer shortcut to the same move, and every day has its text in a screen-reader-only span.'
	},
	'src/routes/admin/settings/pricing/+page.svelte': { count: 6, reason: STATE },
	'src/routes/admin/pages/[slug]/+page.svelte': { count: 4, reason: STATE }
};
