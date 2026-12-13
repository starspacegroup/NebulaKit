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

<section class="lists">
	<h1>My wishlists</h1>
	{#if data.wishlists.length === 0}
		<p>
			You have no wishlists yet. Make one here, or save your cart as a wishlist from the cart page.
		</p>
	{:else}
		<ul>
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
		<ul>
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
		max-width: 44rem;
		margin: 0 auto;
		padding: var(--spacing-lg) var(--spacing-md);
		color: var(--color-text);
	}
	ul {
		list-style: none;
		padding: 0;
	}
	li {
		display: flex;
		flex-direction: column;
		padding: var(--spacing-smd) 0;
		border-bottom: 1px solid var(--color-border);
	}
	.meta {
		color: var(--color-text-secondary);
	}
	form {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-smd);
		margin-top: var(--spacing-lg);
	}
	label {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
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
