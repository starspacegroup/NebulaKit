<script lang="ts">
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import { invalidateAll, goto } from '$app/navigation';
	import { formatMoney } from '@nebulakit/commerce';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const list = $derived(data.wishlist);
	const shareUrl = $derived(`${data.origin}/w/${list.shareToken}`);

	let problem = $state('');
	let copied = $state(false);

	async function call(url: string, method: string, body?: unknown): Promise<boolean> {
		problem = '';
		const response = await fetch(url, {
			method,
			headers: { 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		if (response.ok) {
			await invalidateAll();
			return true;
		}
		const result = await response.json().catch(() => ({}));
		problem = [...(result.details ?? []), result.error ?? 'Something went wrong.'].join(' ');
		return false;
	}

	async function copy() {
		await navigator.clipboard?.writeText(shareUrl);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}

	// ---- settings
	let title = $state('');
	let note = $state('');
	let displayName = $state('');
	$effect(() => {
		title = list.title;
		note = list.note;
		displayName = list.displayName;
	});
	const saveSettings = (e: SubmitEvent) => {
		e.preventDefault();
		return call(`/api/wishlists/${list.id}`, 'PATCH', { title, note, displayName });
	};

	// ---- items
	let productId = $state('');
	let productLink = $state('');
	let quantity = $state(1);
	let size = $state('');
	let color = $state('');
	let details = $state('');
	let itemNote = $state('');
	let priority = $state(false);
	async function add(e: SubmitEvent) {
		e.preventDefault();
		const options: Record<string, string> = {};
		if (size) options.Size = size;
		if (color) options.Color = color;
		if (details) options.Details = details;
		const ok = await call(`/api/wishlists/${list.id}/items`, 'POST', {
			...(productLink.trim() ? { productLink: productLink.trim() } : { productId }),
			quantity,
			options,
			note: itemNote,
			priority: priority ? 1 : 0
		});
		if (ok) {
			size = color = details = itemNote = productLink = '';
			quantity = 1;
			priority = false;
		}
	}

	// ---- address
	let editing = $state<string | 'new' | null>(null);
	let label = $state('');
	let address = $state({
		name: '',
		line1: '',
		line2: '',
		city: '',
		state: '',
		postalCode: '',
		country: 'US'
	});
	async function edit(id: string | 'new') {
		editing = id;
		label = '';
		if (id === 'new') {
			address = {
				name: '',
				line1: '',
				line2: '',
				city: '',
				state: '',
				postalCode: '',
				country: 'US'
			};
			return;
		}
		const response = await fetch(`/api/wishlist-addresses/${id}`);
		const body = await response.json();
		label = data.addresses.find((a) => a.id === id)?.label ?? '';
		address = { line2: '', state: '', ...body.address };
	}
	async function saveAddress(e: SubmitEvent) {
		e.preventDefault();
		const payload = { label, address };
		if (editing === 'new') {
			problem = '';
			const response = await fetch('/api/wishlist-addresses', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const body = await response.json();
			if (!response.ok) {
				problem = [...(body.details ?? []), body.error].join(' ');
				return;
			}
			if (await call(`/api/wishlists/${list.id}/address`, 'PUT', { addressId: body.id }))
				editing = null;
		} else if (await call(`/api/wishlist-addresses/${editing}`, 'PUT', payload)) {
			editing = null;
		}
	}

	async function remove() {
		if (await call(`/api/wishlists/${list.id}`, 'DELETE')) await goto('/wishlists');
	}
</script>

<SharingMeta title={list.title} noindex={true} />

<section class="manage page-fill">
	<p><a href="/wishlists">← My wishlists</a></p>
	<h1>{list.title}</h1>
	{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

	<div class="split">
		<div class="main-col">
			<h2>Items</h2>
			{#if list.items.length === 0}<p>No items yet.</p>{/if}
			<ul class="items">
				{#each list.items as item (item.id)}
					<li>
						<div>
							<strong>{item.product.name}</strong>
							<span class="meta">{formatMoney(item.product.priceCents, item.product.currency)}</span
							>
							{#if Object.keys(item.options).length}
								<span class="meta"
									>{Object.entries(item.options)
										.map(([k, v]) => `${k}: ${v}`)
										.join(' · ')}</span
								>
							{/if}
							{#if item.note}<span class="meta">{item.note}</span>{/if}
							{#if item.purchased !== null}<span class="meta"
									>{item.purchased} of {item.wanted} bought</span
								>{/if}
						</div>
						<label>
							Qty
							<input
								type="number"
								min="1"
								max="99"
								value={item.wanted}
								onchange={(e) =>
									call(`/api/wishlists/${list.id}/items/${item.id}`, 'PATCH', {
										quantity: e.currentTarget.valueAsNumber
									})}
							/>
						</label>
						<button
							type="button"
							onclick={() =>
								call(`/api/wishlists/${list.id}/items/${item.id}`, 'PATCH', {
									priority: item.priority ? 0 : 1
								})}
						>
							{item.priority ? 'Most wanted ✓' : 'Mark most wanted'}
						</button>
						<button
							type="button"
							onclick={() => call(`/api/wishlists/${list.id}/items/${item.id}`, 'DELETE')}
							>Remove</button
						>
					</li>
				{/each}
			</ul>

			<form onsubmit={add}>
				<h3>Add a product</h3>
				<label>
					Product
					<select bind:value={productId} required={!productLink.trim()}>
						<option value="" disabled>Choose…</option>
						{#each data.products as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
					</select>
				</label>
				<label>
					Or paste a link to a product page
					<input bind:value={productLink} maxlength="500" placeholder="https://…/shop/blue-tee" />
				</label>
				<label>How many<input type="number" min="1" max="99" bind:value={quantity} /></label>
				<label>Size<input bind:value={size} maxlength="60" /></label>
				<label>Color<input bind:value={color} maxlength="60" /></label>
				<label>Other details<input bind:value={details} maxlength="60" /></label>
				<label>Note for buyers<input bind:value={itemNote} maxlength="300" /></label>
				<label class="inline"><input type="checkbox" bind:checked={priority} /> Most wanted</label>
				<button type="submit">Add</button>
			</form>

			{#if list.gifts.length}
				<h2>Gifts so far</h2>
				<ul>
					{#each list.gifts as gift (gift.orderId)}
						<li>
							{gift.fromName ?? 'Someone'} · {gift.status}
							{#if gift.message}<span class="meta">“{gift.message}”</span>{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
		<aside class="side-col">
			<h2>Share</h2>
			{#if list.visibility === 'link'}
				<p>Anyone with this link can see the list and buy from it.</p>
				<p>
					<input
						type="text"
						readonly
						value={shareUrl}
						aria-label="Share link"
						onfocus={(e) => e.currentTarget.select()}
					/>
				</p>
				<button type="button" onclick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
				<button
					type="button"
					onclick={() => call(`/api/wishlists/${list.id}`, 'PATCH', { visibility: 'private' })}
					>Stop sharing</button
				>
			{:else}
				<p>This list is private. Nobody can open it.</p>
				<button
					type="button"
					onclick={() => call(`/api/wishlists/${list.id}`, 'PATCH', { visibility: 'link' })}
					>Share by link</button
				>
			{/if}
			{#if !list.addressId}
				<p role="status" class="problem">
					Add a delivery address below before anyone can buy from this list.
				</p>
			{/if}

			<h2>Delivery address</h2>
			<p class="meta">Buyers never see it. It is only used to ship gifts to you.</p>
			{#if data.addresses.length}
				<label>
					Ship this list's gifts to
					<select
						value={list.addressId ?? ''}
						onchange={(e) =>
							call(`/api/wishlists/${list.id}/address`, 'PUT', {
								addressId: e.currentTarget.value || null
							})}
					>
						<option value="">No address</option>
						{#each data.addresses as a (a.id)}
							<option value={a.id}>{a.label || 'Address'} ({a.country})</option>
						{/each}
					</select>
				</label>
				{#if list.addressId}
					<button type="button" onclick={() => edit(list.addressId as string)}
						>Edit this address</button
					>
				{/if}
			{/if}
			<button type="button" onclick={() => edit('new')}>New address</button>
			{#if editing}
				<form onsubmit={saveAddress}>
					<label>Label (only you see it)<input bind:value={label} maxlength="60" /></label>
					<label>Full name<input bind:value={address.name} required autocomplete="name" /></label>
					<label
						>Address<input
							bind:value={address.line1}
							required
							autocomplete="address-line1"
						/></label
					>
					<label
						>Address line 2<input bind:value={address.line2} autocomplete="address-line2" /></label
					>
					<label
						>City<input bind:value={address.city} required autocomplete="address-level2" /></label
					>
					<label
						>State / region<input bind:value={address.state} autocomplete="address-level1" /></label
					>
					<label
						>Postal code<input
							bind:value={address.postalCode}
							required
							autocomplete="postal-code"
						/></label
					>
					<label
						>Country (2 letters)<input
							bind:value={address.country}
							required
							maxlength="2"
							autocomplete="country"
						/></label
					>
					<button type="submit">Save address</button>
					<button type="button" onclick={() => (editing = null)}>Cancel</button>
				</form>
			{/if}

			<h2>What the link shows</h2>
			<form onsubmit={saveSettings}>
				<label>Title<input bind:value={title} maxlength="80" required /></label>
				<label
					>Note for buyers<textarea bind:value={note} maxlength="500" rows="2"></textarea></label
				>
				<label>
					Name shown to buyers (leave empty to show none)
					<input bind:value={displayName} maxlength="60" />
				</label>
				<label class="inline">
					<input
						type="checkbox"
						checked={list.showCountry}
						onchange={(e) =>
							call(`/api/wishlists/${list.id}`, 'PATCH', { showCountry: e.currentTarget.checked })}
					/>
					Show my country to buyers
				</label>
				<label class="inline">
					<input
						type="checkbox"
						checked={list.surprise}
						onchange={(e) =>
							call(`/api/wishlists/${list.id}`, 'PATCH', { surprise: e.currentTarget.checked })}
					/>
					Keep gifts a surprise (I won't see what was bought or by whom)
				</label>
				<button type="submit">Save</button>
			</form>

			<h2>Delete</h2>
			<button type="button" class="danger" onclick={remove}>Delete this wishlist</button>
		</aside>
	</div>
</section>

<style>
	.manage {
		padding-block: var(--spacing-lg);
		color: var(--color-text);
	}
	.main-col,
	.side-col {
		min-width: 0;
	}
	form {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-smd);
		margin: var(--spacing-md) 0;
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
	select,
	textarea {
		min-height: 2.75rem;
		padding: var(--spacing-xs) var(--spacing-sm);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-background);
		color: var(--color-text);
		font: inherit;
	}
	button {
		min-height: 2.75rem;
		padding: 0 var(--spacing-mdl);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-background);
		color: var(--color-text);
		font: inherit;
		cursor: pointer;
		margin: var(--spacing-xs) var(--spacing-xs) var(--spacing-xs) 0;
		align-self: flex-start;
	}
	form button[type='submit'] {
		border: 0;
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
		font-weight: 600;
	}
	button:focus-visible,
	input:focus-visible,
	select:focus-visible,
	textarea:focus-visible {
		outline: 3px solid var(--color-primary);
		outline-offset: 2px;
	}
	.items {
		list-style: none;
		padding: 0;
	}
	.items li {
		display: grid;
		grid-template-columns: 1fr auto auto auto;
		gap: var(--spacing-smd);
		align-items: center;
		padding: var(--spacing-sm) 0;
		border-bottom: 1px solid var(--color-border);
	}
	.items li > div {
		display: flex;
		flex-direction: column;
	}
	.items input[type='number'] {
		width: 5rem;
	}
	@media (max-width: 36rem) {
		.items li {
			grid-template-columns: 1fr;
		}
	}
	.meta {
		color: var(--color-text-secondary);
	}
	.problem {
		color: var(--color-danger);
	}
	.danger {
		color: var(--color-danger);
	}
</style>
