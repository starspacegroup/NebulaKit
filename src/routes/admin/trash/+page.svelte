<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatDateTime } from '$lib/utils/timezone';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData & { timeZone?: string }; form: ActionData } = $props();

	const kinds: Record<string, string> = {
		product: 'Product',
		content_item: 'Content',
		redirect: 'Redirect'
	};
</script>

<svelte:head><title>Recently deleted</title></svelte:head>

<section class="trash">
	<h1>Recently deleted</h1>
	<p>
		Products, content and redirects that were deleted. Restore puts one back as it was. History is
		kept for {data.retentionDays} days. Orders keep their own copy of what was bought, so restoring a
		product does not change them.
	</p>

	<form method="POST" action="?/toggle" use:enhance class="setting">
		<input type="hidden" name="enabled" value={data.enabled ? '0' : '1'} />
		<span>History is <strong>{data.enabled ? 'on' : 'off'}</strong>.</span>
		{#if data.canToggle}
			<button type="submit">{data.enabled ? 'Turn off' : 'Turn on'}</button>
		{:else}
			<span class="hint">Only the owner can change this.</span>
		{/if}
	</form>

	<div role="status" aria-live="polite">
		{#if form && 'message' in form && form.message}<p class="ok">{form.message}</p>{/if}
		{#if form && 'problem' in form && form.problem}<p class="error" role="alert">
				{form.problem}
			</p>{/if}
	</div>

	{#if data.items.length === 0}
		<p>Nothing has been deleted.</p>
	{:else}
		<ul class="list" aria-label="Recently deleted">
			{#each data.items as item (item.id)}
				<li>
					<span class="kind">{kinds[item.kind] ?? item.kind}</span>
					<span class="name">{item.label}</span>
					<time datetime={item.deletedAt}
						>{formatDateTime(`${item.deletedAt}Z`, data.timeZone ?? 'UTC')}</time
					>
					<form method="POST" action="?/restore" use:enhance>
						<input type="hidden" name="revision" value={item.id} />
						<button type="submit" aria-label="Restore {item.label}">Restore</button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.trash {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-md);
		color: var(--color-text);
	}
	p,
	.hint,
	.kind {
		color: var(--color-text-secondary);
	}
	.setting {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-smd);
		align-items: center;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--spacing-smd);
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-md);
		align-items: center;
		padding: var(--spacing-smd);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}
	.name {
		flex: 1;
	}
	button {
		min-height: 2.75rem;
		padding: 0 var(--spacing-md);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
		font: inherit;
		cursor: pointer;
	}
	.ok {
		color: var(--color-success);
	}
	.error {
		color: var(--color-error);
	}
</style>
