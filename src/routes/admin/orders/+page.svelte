<script lang="ts">
	import { ORDER_STATUSES } from '@nebulakit/commerce';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { defineUrlState, useUrlState } from '$lib/utils/url-state';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The address is the view: Back, reload and a pasted link all show the same orders.
	const view = useUrlState(
		defineUrlState({
			status: { type: 'enum', values: ORDER_STATUSES },
			q: { type: 'string', maxLength: 100 }
		}),
		{ getUrl: () => $page.url, goto }
	);
	const query = $derived.by(() => {
		$page.url; // re-read when the address changes
		return view.get().q.trim().toLowerCase();
	});
	const shown = $derived(
		query
			? data.orders.filter(
					(o) => o.ref.toLowerCase().includes(query) || o.email.toLowerCase().includes(query)
				)
			: data.orders
	);
</script>

<svelte:head><title>Orders</title></svelte:head>

<section class="orders">
	<h1>Orders</h1>
	<p>
		Every order the shop has taken, newest first. An order becomes paid only when Stripe's signed
		notice reaches the site; refunds are made in Stripe and show on the order's page.
	</p>

	<nav class="filters" aria-label="Filter orders by status">
		<a href={view.href({ status: '' })} aria-current={data.status === null ? 'page' : undefined}
			>All</a
		>
		{#each data.statuses as status (status)}
			<a href={view.href({ status })} aria-current={data.status === status ? 'page' : undefined}
				>{status}</a
			>
		{/each}
	</nav>

	<label class="search">
		Search by order or email
		<input
			type="search"
			value={view.get().q}
			oninput={(e) => view.set({ q: e.currentTarget.value })}
		/>
	</label>

	{#if shown.length === 0}
		<p class="empty">
			No orders{data.status ? ` with status ${data.status}` : ''}{query
				? ` matching "${query}"`
				: ' yet'}.
		</p>
	{:else}
		<div class="table-wrap">
			<table>
				<caption class="sr-only">Orders</caption>
				<thead>
					<tr>
						<th scope="col">Order</th>
						<th scope="col">Placed</th>
						<th scope="col">Email</th>
						<th scope="col">Status</th>
						<th scope="col" class="num">Total</th>
						<th scope="col">Paid with</th>
					</tr>
				</thead>
				<tbody>
					{#each shown as order (order.id)}
						<tr>
							<td><a href="/admin/orders/{order.id}">{order.ref}</a></td>
							<td>{order.created}</td>
							<td>{order.email}</td>
							<td><span class="status status-{order.status}">{order.status}</span></td>
							<td class="num">{order.total}</td>
							<td>{order.provider}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	.orders {
		max-width: var(--layout-page-max-width);
		display: flex;
		flex-direction: column;
		gap: var(--spacing-md);
		min-width: 0;
		color: var(--color-text);
	}
	p {
		margin: 0;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-sm);
	}
	.filters a {
		padding: var(--spacing-xs) var(--spacing-smd);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		color: var(--color-text);
		text-decoration: none;
		text-transform: capitalize;
	}
	.filters a[aria-current='page'] {
		border-color: var(--color-primary);
		font-weight: 600;
	}
	.filters a:focus-visible,
	td a:focus-visible {
		outline: 3px solid var(--color-primary);
		outline-offset: 2px;
	}
	.search {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
		max-width: 24rem;
	}
	.search input {
		min-height: 2.75rem;
		padding: 0 var(--spacing-sm);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-background);
		color: var(--color-text);
		font: inherit;
	}
	.table-wrap {
		overflow-x: auto;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th,
	td {
		padding: var(--spacing-sm) var(--spacing-smd);
		border-bottom: 1px solid var(--color-border);
		text-align: left;
		white-space: nowrap;
	}
	th {
		color: var(--color-text-secondary);
		font-weight: 600;
	}
	tbody tr:last-child td {
		border-bottom: 0;
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	td a {
		color: var(--color-primary);
		font-family: var(--font-mono, monospace);
	}
	.status {
		text-transform: capitalize;
	}
	.empty {
		color: var(--color-text-secondary);
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}
</style>
