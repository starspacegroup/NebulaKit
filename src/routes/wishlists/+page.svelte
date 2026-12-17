<script lang="ts">
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let title = $state('');
	let busy = $state(false);
	let problem = $state('');

	async function fromOrder(orderId: string, ref: string) {
		busy = true;
		problem = '';
		try {
			const response = await fetch('/api/wishlists', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ title: `Order ${ref} again`, fromOrderId: orderId })
			});
			const body = await response.json();
			if (!response.ok) problem = [...(body.details ?? []), body.error].join(' ');
			else await goto(`/wishlists/${body.id}`);
		} finally {
			busy = false;
		}
	}

	async function create(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		problem = '';
		try {
			const response = await fetch('/api/wishlists', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ title })
			});
			const body = await response.json();
			if (!response.ok) problem = [...(body.details ?? []), body.error].join(' ');
			else await goto(`/wishlists/${body.id}`);
		} finally {
			busy = false;
		}
	}
</script>

<SharingMeta title="My wishlists" noindex={true} />

<section class="lists page-fill">
	<h1>My wishlists</h1>
	{#if data.wishlists.length === 0}
		<p>
			You have no wishlists yet. Make one here, or save your cart as a wishlist from the cart page.
		</p>
	{:else}
		<ul class="fit-grid lists-grid">
			{#each data.wishlists as list (list.id)}
				<li>
					<a href={`/wishlists/${list.id}`}>{list.title}</a>
					<span class="meta">
						{list.itemCount}
						{list.itemCount === 1 ? 'item' : 'items'} ·
						{list.visibility === 'link' ? 'shared by link' : 'private'}
						{#if !list.hasAddress}
							· no address yet{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/if}

	<form onsubmit={create}>
		<label>
			New wishlist
			<input
				type="text"
				bind:value={title}
				maxlength="80"
				required
				placeholder="Birthday, Home, Gear…"
			/>
		</label>
		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
		<button type="submit" disabled={busy}>Create</button>
	</form>

	{#if data.pastOrders.length}
		<h2>Start from something you bought</h2>
		<ul class="fit-grid lists-grid">
			{#each data.pastOrders as past (past.id)}
				<li>
					<span>
						Order {past.ref} · {past.createdAt.slice(0, 10)}
						<span class="meta">
							{past.items
								.map((i) => `${i.quantity} × ${i.name}${i.options ? ` (${i.options})` : ''}`)
								.join(', ')}
						</span>
					</span>
					<button type="button" disabled={busy} onclick={() => fromOrder(past.id, past.ref)}>
						Make a wishlist from this order
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.lists {
		padding-block: var(--spacing-lg);
		color: var(--color-text);
	}
	ul {
		list-style: none;
		padding: 0;
	}
	.lists-grid {
		--fit-min: 22rem;
		margin: 0;
	}
	li {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
		padding: var(--spacing-md);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}
	.meta {
		color: var(--color-text-secondary);
	}
	/* One field and its button share a row, so the form never stretches to a lone wide input. */
	form {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--spacing-smd);
		margin-top: var(--spacing-lg);
	}
	label {
		display: flex;
		flex: 1 1 20rem;
		flex-direction: column;
		gap: var(--spacing-xs);
		max-width: 40rem;
	}
	input {
		min-height: 2.75rem;
		padding: 0 var(--spacing-sm);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-background);
		color: var(--color-text);
		font: inherit;
	}
	button {
		min-height: 2.75rem;
		padding: 0 var(--spacing-mdl);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
		align-self: flex-start;
	}
	button:focus-visible,
	input:focus-visible {
		outline: 3px solid var(--color-primary);
		outline-offset: 2px;
	}
	.problem {
		color: var(--color-danger);
	}
</style>
