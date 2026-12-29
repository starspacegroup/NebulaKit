<script lang="ts">
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import { page } from '$app/state';
	import { formatMoney } from '@nebulakit/commerce';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let picks = $state<Record<string, number>>({});
	let email = $state('');
	let fromName = $state('');
	let anonymous = $state(false);
	let message = $state('');
	let placing = $state(false);
	let problems = $state<string[]>([]);

	const thanks = $derived(page.url.searchParams.get('thanks') === '1');
	const chosen = $derived(
		data.wishlist.items.filter((item) => (picks[item.id] ?? 0) > 0 && item.remaining > 0)
	);
	const subtotal = $derived(
		chosen.reduce((sum, item) => sum + item.product.priceCents * (picks[item.id] ?? 0), 0)
	);
	const currency = $derived(chosen[0]?.product.currency ?? 'usd');

	function pick(id: string, value: number, max: number) {
		picks[id] = Math.min(Math.max(Math.trunc(value) || 0, 0), max);
	}

	async function buy(event: SubmitEvent) {
		event.preventDefault();
		problems = [];
		placing = true;
		try {
			const response = await fetch(`/api/gifts/${data.token}/checkout`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email,
					items: chosen.map((item) => ({ itemId: item.id, quantity: picks[item.id] })),
					fromName: anonymous ? null : fromName || null,
					message
				})
			});
			const body = await response.json();
			if (!response.ok) {
				problems = [...(body.details ?? []), body.error].filter(Boolean);
				return;
			}
			if (body.payment.redirectUrl) location.href = body.payment.redirectUrl;
			else problems = ['Your order is placed. The shop will arrange payment by email.'];
		} catch {
			problems = ['Something went wrong. Please try again.'];
		} finally {
			placing = false;
		}
	}
</script>

<SharingMeta title={data.wishlist.title} noindex={true} />

<section class="gift page-fill">
	<h1>{data.wishlist.title}</h1>
	{#if data.wishlist.ownerName}<p class="owner">By {data.wishlist.ownerName}</p>{/if}
	{#if data.wishlist.note}<p>{data.wishlist.note}</p>{/if}
	{#if data.wishlist.country}<p class="meta">Ships to: {data.wishlist.country}</p>{/if}
	<p class="privacy">
		Gifts from this list are delivered for you. The recipient's address stays private: you never see
		it.
	</p>

	{#if thanks}
		<p role="status" class="notice">Thank you! Your gift is being arranged.</p>
	{/if}

	{#if !data.wishlist.canReceive}
		<p role="status">
			This list can't take gifts yet because its owner hasn't set a delivery address.
		</p>
	{/if}

	{#if data.wishlist.items.length === 0}
		<p>Nothing on this list yet.</p>
	{:else}
		<form onsubmit={buy} class="split">
			<ul class="items">
				{#each data.wishlist.items as item (item.id)}
					<li class:done={item.remaining === 0}>
						{#if item.product.imageUrl}<img src={item.product.imageUrl} alt="" />{/if}
						<div class="what">
							<strong>{item.product.name}</strong>
							{#if item.priority === 1}<span class="badge">Most wanted</span>{/if}
							{#if Object.keys(item.options).length}
								<ul class="options">
									{#each Object.entries(item.options) as [key, value] (key)}
										<li>{key}: {value}</li>
									{/each}
								</ul>
							{/if}
							{#if item.note}<p class="note">{item.note}</p>{/if}
							<p class="meta">
								{formatMoney(item.product.priceCents, item.product.currency)} ·
								{item.remaining === 0
									? 'Already taken care of'
									: `${item.remaining} of ${item.wanted} still wanted`}
							</p>
						</div>
						{#if item.remaining > 0 && item.product.available && data.wishlist.canReceive}
							<label>
								Give
								<input
									type="number"
									min="0"
									max={item.remaining}
									value={picks[item.id] ?? 0}
									oninput={(e) => pick(item.id, e.currentTarget.valueAsNumber, item.remaining)}
								/>
							</label>
						{:else if !item.product.available}
							<span class="meta">No longer sold</span>
						{/if}
					</li>
				{/each}
			</ul>

			{#if chosen.length > 0}
				<fieldset>
					<legend>Send it</legend>
					<p>Items {formatMoney(subtotal, currency)}. Shipping and tax are added at payment.</p>
					<label>
						Your email (for your receipt)
						<input type="email" bind:value={email} required autocomplete="email" />
					</label>
					<label>
						Your name, to show on the gift
						<input type="text" bind:value={fromName} maxlength="60" disabled={anonymous} />
					</label>
					<label class="inline">
						<input type="checkbox" bind:checked={anonymous} /> Send anonymously
					</label>
					<label>
						A message (optional)
						<textarea bind:value={message} maxlength="500" rows="3"></textarea>
					</label>
					{#if problems.length}
						<ul class="problems" role="alert">
							{#each problems as problem (problem)}<li>{problem}</li>{/each}
						</ul>
					{/if}
					<button type="submit" disabled={placing}
						>{placing ? 'Placing…' : 'Continue to payment'}</button
					>
				</fieldset>
			{:else}
				<p class="meta">Choose how many of an item to give. The details to send it appear here.</p>
			{/if}
		</form>
	{/if}
</section>

<style>
	.gift {
		padding-block: var(--spacing-lg);
		color: var(--color-text);
	}
	.owner,
	.meta,
	.privacy {
		color: var(--color-text-secondary);
	}
	.items {
		list-style: none;
		margin: var(--spacing-md) 0;
		padding: 0;
	}
	.items > li {
		display: grid;
		grid-template-columns: auto 1fr auto;
		gap: var(--spacing-smd);
		align-items: center;
		padding: var(--spacing-smd) 0;
		border-bottom: 1px solid var(--color-border);
	}
	.items > li.done {
		opacity: 0.6;
	}
	.items img {
		width: 4rem;
		height: 4rem;
		object-fit: cover;
		border-radius: var(--radius-sm);
	}
	.options {
		list-style: none;
		margin: var(--spacing-xs) 0;
		padding: 0;
		display: flex;
		gap: var(--spacing-sm);
		flex-wrap: wrap;
	}
	.options li {
		padding: var(--spacing-2xs) var(--spacing-sm);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
	}
	.badge {
		margin-left: var(--spacing-sm);
		padding: var(--spacing-2xs) var(--spacing-sm);
		border: 1px solid var(--color-primary);
		border-radius: var(--radius-sm);
	}
	.note {
		margin: var(--spacing-xs) 0;
	}
	fieldset {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-smd);
		border: 0;
		padding: 0;
	}
	legend {
		font-weight: 600;
		padding: 0;
		margin-bottom: var(--spacing-sm);
	}
	label {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
	}
	label.inline {
		flex-direction: row;
		align-items: center;
		gap: var(--spacing-sm);
	}
	input:not([type='checkbox']),
	textarea {
		min-height: 2.75rem;
		padding: var(--spacing-xs) var(--spacing-sm);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-background);
		color: var(--color-text);
		font: inherit;
	}
	.items input[type='number'] {
		width: 5rem;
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
	}
	button:disabled {
		opacity: 0.6;
		cursor: wait;
	}
	button:focus-visible,
	input:focus-visible,
	textarea:focus-visible {
		outline: 3px solid var(--color-primary);
		outline-offset: 2px;
	}
	.problems {
		margin: 0;
		padding-left: var(--spacing-mdl);
		color: var(--color-danger);
	}
	.notice {
		padding: var(--spacing-smd);
		border: 1px solid var(--color-success);
		border-radius: var(--radius-md);
	}
</style>
