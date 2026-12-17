<script lang="ts">
	import { formatDateTime, NO_DATE } from '$lib/utils/timezone';
	import type { PageData } from './$types';
	import ObfuscatedText from '$lib/components/admin/ObfuscatedText.svelte';

	export let data: PageData;

	function formatDate(value: string): string {
		const shown = formatDateTime(value, data.timeZone);
		return shown === NO_DATE ? value : shown;
	}
</script>

<svelte:head>
	<title>Early access | Admin</title>
</svelte:head>

<div class="page-header">
	<h1>Early access</h1>
	{#if data.revealed}
		<a class="filter-link" href="/api/early-access?format=csv" data-sveltekit-reload>
			Download CSV
		</a>
	{:else}
		<span class="note">Turn on PII reveal (owner) to download the CSV.</span>
	{/if}
</div>

<p class="count">
	{data.total} address{data.total === 1 ? '' : 'es'} collected on the holding page.
</p>

{#if data.signups.length === 0}
	<p class="empty">Nobody has joined yet.</p>
{:else}
	<div class="table-wrap">
		<table>
			<thead>
				<tr><th>Date</th><th>Email</th></tr>
			</thead>
			<tbody>
				{#each data.signups as s (s.id)}
					<tr>
						<td>{formatDate(s.createdAt)}</td>
						<td><ObfuscatedText value={s.email} /></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.totalPages > 1}
		<div class="pagination">
			{#if data.page > 1}<a href="/admin/early-access?page={data.page - 1}">← Prev</a>{/if}
			<span>Page {data.page} of {data.totalPages}</span>
			{#if data.page < data.totalPages}<a href="/admin/early-access?page={data.page + 1}">Next →</a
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
