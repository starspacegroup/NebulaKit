<script lang="ts">
	import { alertDialog } from '$lib/ui';

	/** The signed-in user from the root layout; the banner shows only during an impersonation. */
	export let user: { name?: string; login?: string; impersonator?: { login: string } } | null =
		null;

	let stopping = false;

	async function stop() {
		stopping = true;
		try {
			const response = await fetch('/api/auth/impersonation/stop', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: '{}'
			});
			const result = await response.json().catch(() => ({}));
			if (response.ok) {
				window.location.assign(result.redirectTo || '/');
				return;
			}
			await alertDialog(result.message || 'Could not stop. Sign out to end the session.');
		} catch {
			await alertDialog('Could not reach the site. Sign out to end the session.');
		} finally {
			stopping = false;
		}
	}
</script>

{#if user?.impersonator}
	<div
		class="impersonation"
		role="region"
		aria-label="Impersonation"
		data-testid="impersonation-banner"
	>
		<p>
			You are signed in as <strong>{user.name || user.login}</strong>, acting as
			<strong>{user.impersonator.login}</strong>.
		</p>
		<button type="button" on:click={stop} disabled={stopping}>Stop impersonating</button>
	</div>
{/if}

<style>
	.impersonation {
		position: sticky;
		top: 0;
		z-index: 60;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: var(--spacing-md);
		padding: var(--spacing-sm) var(--spacing-md);
		background: var(--color-surface);
		border-bottom: 2px solid var(--color-warning);
		color: var(--color-text);
	}

	p {
		margin: 0;
	}

	button {
		min-height: 2.75rem;
		padding: 0 var(--spacing-md);
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
		font: inherit;
		font-weight: 500;
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
