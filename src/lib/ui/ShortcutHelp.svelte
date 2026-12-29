<!--
	ShortcutHelp — the "?" dialog: every shortcut in the table, grouped, written for this platform
	(⌘ on a Mac, Ctrl elsewhere). Feed it `shortcuts.list()` from `createShortcuts()`. Bind `open`.
-->
<script lang="ts">
	import Dialog from './Dialog.svelte';
	import Kbd from './Kbd.svelte';
	import type { ShortcutRow } from './shortcuts';

	export let open = false;
	export let title = 'Keyboard shortcuts';
	export let groups: { group: string; items: ShortcutRow[] }[] = [];
</script>

<Dialog bind:open {title}>
	{#if groups.length === 0}
		<p class="shortcut-help__empty">No shortcuts are registered.</p>
	{/if}
	{#each groups as { group, items } (group)}
		<section class="shortcut-help__group" aria-label={group}>
			<h3>{group}</h3>
			<dl>
				{#each items as item (item.id)}
					<div class="shortcut-help__row">
						<dt>{item.label}</dt>
						<dd>
							{#if item.chord}
								{#each item.parts as part, i (i)}
									{#if i > 0}<span class="shortcut-help__then">then</span>{/if}
									<Kbd keys={[part]} />
								{/each}
							{:else}
								<Kbd keys={item.parts} />
							{/if}
						</dd>
					</div>
				{/each}
			</dl>
		</section>
	{/each}
</Dialog>

<style>
	.shortcut-help__group + .shortcut-help__group {
		margin-top: var(--spacing-md);
	}

	h3 {
		margin: 0 0 var(--spacing-xs);
		color: var(--color-text-secondary);
		font-size: 0.875rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	dl {
		display: grid;
		gap: var(--spacing-xs);
		margin: 0;
	}

	.shortcut-help__row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--spacing-md);
	}

	dt {
		margin: 0;
	}

	dd {
		display: inline-flex;
		align-items: center;
		gap: var(--spacing-xs);
		margin: 0;
	}

	.shortcut-help__then {
		color: var(--color-text-secondary);
		font-size: 0.75rem;
	}

	.shortcut-help__empty {
		margin: 0;
		color: var(--color-text-secondary);
	}
</style>
