<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';
	import { guardedEnhance } from '$lib/utils/form-guard';
	import { draft } from '$lib/utils/form-draft';

	// Delete asks first; saving does not.
	const guardRow = guardedEnhance({
		confirm: ({ submitter }) =>
			submitter?.getAttribute('formaction') === '?/delete'
				? {
						title: 'Delete this redirect?',
						description: 'The old address will show "not found" again.',
						confirmLabel: 'Delete',
						tone: 'danger'
					}
				: undefined
	});

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const statuses = [
		[301, '301 Moved permanently'],
		[302, '302 Found (temporary)'],
		[307, '307 Temporary, keep method'],
		[308, '308 Permanent, keep method']
	] as const;
</script>

<svelte:head><title>Redirects</title></svelte:head>

<section class="redirects">
	<h1>Redirects</h1>
	<p>
		Send an old address to a new one. A redirect applies only where the site would otherwise show
		"not found", so it can never hide a live page. The new address is a path on this site or an
		https address on an allowed host.
	</p>

	<form
		method="POST"
		action="?/create"
		use:enhance={guardedEnhance()}
		use:draft={{ key: 'admin-redirect-new' }}
		class="create"
		aria-labelledby="add-heading"
	>
		<h2 id="add-heading">Add a redirect</h2>
		<label>
			Old address
			<input
				name="from_path"
				required
				maxlength="500"
				placeholder="/old-page"
				value={form?.action === 'create' ? (form.values?.fromPath ?? '') : ''}
			/>
		</label>
		<label>
			New address
			<input
				name="to_path"
				required
				maxlength="500"
				placeholder="/new-page"
				value={form?.action === 'create' ? (form.values?.toPath ?? '') : ''}
			/>
		</label>
		<label>
			Status
			<select name="status">
				{#each statuses as [code, label] (code)}
					<option value={code}>{label}</option>
				{/each}
			</select>
		</label>
		<button type="submit">Add redirect</button>
	</form>

	<div role="status" aria-live="polite">
		{#if form?.message}<p class="ok">{form.message}</p>{/if}
		{#if form?.problem}<p class="error" role="alert">{form.problem}</p>{/if}
	</div>

	{#if data.redirects.length === 0}
		<p>No redirects yet.</p>
	{:else}
		<ul class="list" aria-label="Redirects">
			{#each data.redirects as redirect (redirect.id)}
				<li>
					<form method="POST" action="?/update" use:enhance={guardRow} class="row">
						<input type="hidden" name="id" value={redirect.id} />
						<label>
							Old address
							<input name="from_path" value={redirect.fromPath} required maxlength="500" />
						</label>
						<label>
							New address
							<input name="to_path" value={redirect.toPath} required maxlength="500" />
						</label>
						<label>
							Status
							<select name="status">
								{#each statuses as [code, label] (code)}
									<option value={code} selected={code === redirect.status}>{label}</option>
								{/each}
							</select>
						</label>
						<span class="hits">{redirect.hits} {redirect.hits === 1 ? 'hit' : 'hits'}</span>
						<button type="submit">Save</button>
						<button
							type="submit"
							formaction="?/delete"
							class="danger"
							aria-label="Delete redirect from {redirect.fromPath}">Delete</button
						>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.redirects {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-md);
		color: var(--color-text);
	}
	p {
		color: var(--color-text-secondary);
	}
	.create,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-smd);
		align-items: flex-end;
	}
	.create h2 {
		flex-basis: 100%;
		margin: 0;
		font-size: 1.1rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
	}
	input,
	select {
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
		padding: 0 var(--spacing-md);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
		font: inherit;
		cursor: pointer;
	}
	button.danger {
		background: var(--color-danger-solid);
		color: var(--color-on-solid);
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
		padding: var(--spacing-smd);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}
	.hits {
		align-self: center;
		color: var(--color-text-secondary);
	}
	.ok {
		color: var(--color-success);
	}
	.error {
		color: var(--color-error);
	}
</style>
