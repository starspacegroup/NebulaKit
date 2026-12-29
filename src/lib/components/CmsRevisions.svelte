<script lang="ts">
	/**
	 * Saved versions of a content item: when, by whom, which fields changed. Putting one back is
	 * itself saved as a new version, so it can be undone the same way. Empty until an admin turns
	 * history on (/admin/trash).
	 */
	import { onMount } from 'svelte';
	import { confirmDialog } from '$lib/ui';
	import { formatDateTime } from '$lib/utils/timezone';

	let {
		typeSlug,
		itemId,
		timeZone = 'UTC'
	}: { typeSlug: string; itemId: string; timeZone?: string } = $props();

	interface Summary {
		id: string;
		action: string;
		title: string;
		createdAt: string;
		changed: string[];
	}

	let revisions = $state<Summary[]>([]);
	let loaded = $state(false);
	let busy = $state(false);
	let problem = $state('');
	const base = $derived(`/api/cms/${typeSlug}/${itemId}/revisions`);

	async function load() {
		try {
			const response = await fetch(base);
			if (response.ok) revisions = ((await response.json()) as { revisions: Summary[] }).revisions;
		} finally {
			loaded = true;
		}
	}
	onMount(load);

	async function restore(revision: Summary) {
		const ok = await confirmDialog({
			title: 'Put this version back?',
			description: 'The version you have now stays in the history.',
			confirmLabel: 'Put it back'
		});
		if (!ok) return;
		busy = true;
		problem = '';
		const response = await fetch(`${base}/${revision.id}/restore`, { method: 'POST' });
		if (response.ok) {
			// The editor above holds the old text in its boxes: start it again from what is saved.
			location.reload();
			return;
		}
		const body = (await response.json().catch(() => null)) as { message?: string } | null;
		problem = body?.message ?? 'Could not put that version back.';
		busy = false;
	}
</script>

{#if loaded && revisions.length > 0}
	<section class="history" aria-labelledby="history-heading">
		<h2 id="history-heading">History</h2>
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
		<ol class="list">
			{#each revisions as r, i (r.id)}
				<li>
					<strong>{formatDateTime(`${r.createdAt.replace(' ', 'T')}Z`, timeZone)}</strong>
					<span class="meta">{r.action}</span>
					{#if r.changed.length}<span class="meta">changed {r.changed.join(', ')}</span>{/if}
					{#if i === 0}
						<span class="meta">current</span>
					{:else}
						<button type="button" disabled={busy} onclick={() => restore(r)}>Put back</button>
					{/if}
				</li>
			{/each}
		</ol>
	</section>
{/if}

<style>
	.history {
		margin-top: var(--spacing-xl);
		padding: var(--spacing-mdl);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		color: var(--color-text);
	}
	h2 {
		margin: 0 0 var(--spacing-sm);
		font-size: 1.15rem;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--spacing-sm);
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-sm) var(--spacing-md);
		align-items: baseline;
	}
	.meta {
		color: var(--color-text-secondary);
		font-size: 0.9rem;
	}
	button {
		font: inherit;
		cursor: pointer;
		padding: var(--spacing-xs) var(--spacing-smd);
		border-radius: var(--radius-sm);
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text);
	}
	.error {
		color: var(--color-error);
	}
</style>
