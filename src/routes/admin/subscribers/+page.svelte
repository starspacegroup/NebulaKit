<script lang="ts">
	import { enhance } from '$app/forms';
	import ObfuscatedText from '$lib/components/admin/ObfuscatedText.svelte';
	import { formatDateTime, NO_DATE } from '$lib/utils/timezone';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	function formatDate(value: string): string {
		const shown = formatDateTime(value, data.timeZone);
		return shown === NO_DATE ? value : shown;
	}
</script>

<svelte:head>
	<title>Subscribers | Admin</title>
</svelte:head>

<div class="page-header">
	<h1>Subscribers</h1>
	{#if data.revealed}
		<a class="filter-link" href="/api/subscribers?format=csv" data-sveltekit-reload>
			Download CSV
		</a>
	{:else}
		<span class="note">Turn on PII reveal (owner) to download the CSV.</span>
	{/if}
</div>

<form method="POST" action="?/toggle" use:enhance class="setting">
	<input type="hidden" name="enabled" value={data.enabled ? '0' : '1'} />
	<span
		>The signup form (<code>/api/subscribe</code>) is
		<strong>{data.enabled ? 'on' : 'off'}</strong>.</span
	>
	{#if data.canToggle}
		<button type="submit">{data.enabled ? 'Turn off' : 'Turn on'}</button>
	{:else}
		<span class="note">Only the owner can change this.</span>
	{/if}
</form>
{#if form && 'message' in form && form.message}<p class="note" role="status">{form.message}</p>{/if}

<p class="count">{data.total} signed up, {data.active} still subscribed.</p>

{#if data.subscribers.length === 0}
	<p class="empty">Nobody has signed up yet.</p>
{:else}
	<div class="table-wrap">
		<table>
			<thead>
				<tr><th>Date</th><th>Email</th><th>Name</th><th>From</th><th>Status</th></tr>
			</thead>
			<tbody>
				{#each data.subscribers as s (s.id)}
					<tr>
						<td>{formatDate(s.createdAt)}</td>
						<td><ObfuscatedText value={s.email} /></td>
						<td>{s.name ?? ''}</td>
						<td>{s.source ?? ''}</td>
						<td>{s.unsubscribedAt ? 'Unsubscribed' : 'Subscribed'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.totalPages > 1}
		<div class="pagination">
			{#if data.page > 1}<a href="/admin/subscribers?page={data.page - 1}">← Prev</a>{/if}
			<span>Page {data.page} of {data.totalPages}</span>
			{#if data.page < data.totalPages}<a href="/admin/subscribers?page={data.page + 1}">Next →</a
				>{/if}
		</div>
	{/if}
{/if}

<style>
	.page-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--spacing-md);
		flex-wrap: wrap;
	}
	h1 {
		font-size: 1.75rem;
		font-weight: 700;
		color: var(--color-text);
	}
	.filter-link {
		color: var(--color-primary);
		text-decoration: none;
		font-size: 0.9rem;
	}
	.setting {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-smd);
		align-items: center;
		color: var(--color-text);
	}
	.setting button {
		min-height: 2.75rem;
		padding: 0 var(--spacing-md);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
		font: inherit;
		cursor: pointer;
	}
	.note,
	.count,
	.empty {
		color: var(--color-text-secondary);
	}
	.count {
		margin: var(--spacing-sm) 0 var(--spacing-lg);
	}
	.empty {
		padding: var(--spacing-xl) 0;
	}
	.table-wrap {
		overflow-x: auto;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th,
	td {
		padding: var(--spacing-sm) var(--spacing-md);
		text-align: left;
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text);
	}
	th {
		color: var(--color-text-secondary);
		font-weight: 600;
	}
	.pagination {
		display: flex;
		gap: var(--spacing-md);
		align-items: center;
		justify-content: center;
		padding: var(--spacing-lg) 0;
	}
	.pagination a {
		color: var(--color-primary);
	}
</style>
