<script lang="ts">
	import { enhance } from '$app/forms';
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const left = $derived(data.left || Boolean(form && 'done' in form && form.done));
</script>

<SharingMeta title="Unsubscribe" noindex={true} />

<section class="page-fill unsub">
	<h1>{left ? 'You are unsubscribed' : 'Unsubscribe'}</h1>
	{#if left}
		<p>{data.email} will not get more email from us.</p>
	{:else}
		<p>Stop sending email to {data.email}?</p>
		<form method="POST" use:enhance>
			<button type="submit">Unsubscribe</button>
		</form>
		{#if form && 'error' in form && form.error}<p class="error" role="alert">{form.error}</p>{/if}
	{/if}
</section>

<style>
	.unsub {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-md);
		padding-block: var(--spacing-2xl);
		color: var(--color-text);
	}
	button {
		align-self: flex-start;
		min-height: 2.75rem;
		padding: 0 var(--spacing-md);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
		font: inherit;
		cursor: pointer;
	}
	.error {
		color: var(--color-error);
	}
</style>
