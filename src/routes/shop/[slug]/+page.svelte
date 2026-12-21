<script lang="ts">
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import { addToCart, loadCart, saveCart } from '$lib/shop/cart';
	import { MAX_QUANTITY } from '@nebulakit/commerce';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let quantity = $state(1);
	let message = $state('');
	let listId = $state('');
	let wantSize = $state('');
	let wantColor = $state('');
	let wishMessage = $state('');

	async function addToWishlist(event: SubmitEvent) {
		event.preventDefault();
		const options: Record<string, string> = {};
		if (wantSize) options.Size = wantSize;
		if (wantColor) options.Color = wantColor;
		const response = await fetch(`/api/wishlists/${listId}/items`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ productId: data.product.id, quantity, options })
		});
		const body = await response.json().catch(() => ({}));
		wishMessage = response.ok ? 'Added to your wishlist.' : (body.error ?? 'Could not add it.');
	}

	function add(event: SubmitEvent) {
		event.preventDefault();
		const { product } = data;
		const cart = addToCart(loadCart(localStorage), {
			productId: product.id,
			slug: product.slug,
			name: product.name,
			unitPriceCents: product.priceCents,
			currency: product.currency,
			physical: product.physical,
			quantity
		});
		saveCart(localStorage, cart);
		message = `Added ${quantity} × ${product.name} to your cart.`;
	}
</script>

<SharingMeta
	title={data.product.name}
	description={data.product.description.slice(0, 160)}
	image={data.product.imageUrl ?? ''}
	imageAlt={data.product.name}
	structured={{
		breadcrumb: [
			{ name: 'Shop', path: '/shop' },
			{ name: data.product.name, path: `/shop/${data.product.slug}` }
		],
		product: data.product.structured
	}}
/>

<article class="product page-fill">
	<p><a href="/shop">← Shop</a></p>
	<div class="layout">
		{#if data.product.imageUrl}<img src={data.product.imageUrl} alt="" />{/if}
		<div>
			<h1>{data.product.name}</h1>
			<p class="price">
				{#if data.product.listPrice}<s class="was">{data.product.listPrice}</s>{/if}
				<span data-testid="product-price">{data.product.price}</span>
			</p>
			{#if data.product.description}<p>{data.product.description}</p>{/if}
			<form onsubmit={add}>
				<label>
					Quantity
					<input type="number" min="1" max={MAX_QUANTITY} step="1" bind:value={quantity} required />
				</label>
				<button type="submit">Add to cart</button>
			</form>
			{#if data.wishlists}
				<form onsubmit={addToWishlist} class="wish">
					<h2>Add to a wishlist</h2>
					{#if data.wishlists.length}
						<label>
							List
							<select bind:value={listId} required>
								<option value="" disabled>Choose…</option>
								{#each data.wishlists as w (w.id)}<option value={w.id}>{w.title}</option>{/each}
							</select>
						</label>
						<label>Size <input bind:value={wantSize} maxlength="60" /></label>
						<label>Color <input bind:value={wantColor} maxlength="60" /></label>
						<button type="submit">Add to wishlist</button>
					{:else}
						<p><a href="/wishlists">Make a wishlist</a> first.</p>
					{/if}
					<p role="status">{wishMessage}</p>
				</form>
			{:else}
				<p>
					<a href="/auth/login?next=/shop/{data.product.slug}">Sign in</a> to add this to a wishlist.
				</p>
			{/if}
			<p role="status" class="status">
				{message}
				{#if message}<a href="/cart">View cart</a>{/if}
			</p>
		</div>
	</div>
</article>

<style>
	.product {
		padding-block: var(--spacing-lg);
		color: var(--color-text);
	}
	.layout {
		display: grid;
		gap: var(--spacing-lg);
	}
	@media (min-width: 48rem) {
		.layout:has(img) {
			grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		}
	}
	img {
		width: 100%;
		max-height: 80vh;
		object-fit: contain;
		border-radius: var(--radius-md);
	}
	.price {
		font-size: 1.25rem;
		font-weight: 600;
	}
	.was {
		margin-right: var(--spacing-sm);
		color: var(--color-text-secondary);
		font-weight: 400;
	}
	form {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--spacing-md);
	}
	label {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
	}
	input {
		width: 6rem;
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
	}
	.status {
		min-height: 1.5rem;
		color: var(--color-text-secondary);
	}
</style>
