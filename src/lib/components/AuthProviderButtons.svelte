<script lang="ts">
	import { createEventDispatcher } from 'svelte';

	export let configuredProviders: { github?: boolean; discord?: boolean; google?: boolean } = {};
	export let simulatedProviders: { github?: boolean; discord?: boolean; google?: boolean } = {};
	export let disabled = false;
	export let actionLabel = 'Continue';

	const dispatch = createEventDispatcher<{
		select: { provider: 'github' | 'discord' | 'google' };
	}>();

	$: githubConfigured = configuredProviders.github ?? false;
	$: discordConfigured = configuredProviders.discord ?? false;
	$: googleConfigured = configuredProviders.google ?? false;
	$: githubSimulated = simulatedProviders.github ?? false;
	$: discordSimulated = simulatedProviders.discord ?? false;
	$: googleSimulated = simulatedProviders.google ?? false;
	$: githubAvailable = githubConfigured || githubSimulated;
	$: discordAvailable = discordConfigured || discordSimulated;
	$: googleAvailable = googleConfigured || googleSimulated;
	$: hasAnyProvider = githubAvailable || discordAvailable || googleAvailable;

	function selectProvider(provider: 'github' | 'discord' | 'google') {
		dispatch('select', { provider });
	}
</script>

<div class="sso-buttons">
	{#if githubAvailable}
		<button
			class="sso-button"
			class:simulated={githubSimulated}
			on:click={() => selectProvider('github')}
			{disabled}
		>
			<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
				<path
					d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"
				/>
			</svg>
			{actionLabel} with GitHub
			{#if githubSimulated}
				<span class="pretend-pill overlay">PRETEND</span>
			{/if}
		</button>
	{/if}
	{#if discordAvailable}
		<button
			class="sso-button"
			class:simulated={discordSimulated}
			on:click={() => selectProvider('discord')}
			{disabled}
		>
			<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
				<path
					d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"
				/>
			</svg>
			{actionLabel} with Discord
			{#if discordSimulated}
				<span class="pretend-pill overlay">PRETEND</span>
			{/if}
		</button>
	{/if}
	{#if googleAvailable}
		<button
			class="sso-button"
			class:simulated={googleSimulated}
			on:click={() => selectProvider('google')}
			{disabled}
		>
			<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
				<path
					d="M12.48 10.92v3.28h7.84c-.24 1.84-.85 3.18-1.73 4.1-1.08 1.08-2.77 2.25-5.71 2.25-4.53 0-8.07-3.65-8.07-8.18s3.54-8.18 8.07-8.18c2.44 0 4.29.96 5.6 2.2l2.31-2.31C18.78 1.17 16.1 0 12.48 0 5.87 0 .31 5.39.31 12s5.56 12 12.17 12c3.57 0 6.26-1.17 8.36-3.36 2.16-2.16 2.84-5.21 2.84-7.67 0-.76-.05-1.47-.17-2.05z"
				/>
			</svg>
			{actionLabel} with Google
			{#if googleSimulated}
				<span class="pretend-pill overlay">PRETEND</span>
			{/if}
		</button>
	{/if}
	{#if !hasAnyProvider}
		<p class="no-providers-message">
			No OAuth providers configured. Please contact the administrator.
		</p>
	{/if}
</div>

{#if hasAnyProvider}
	<div class="divider">
		<span>or</span>
	</div>
{/if}

<style>
	.sso-buttons {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-md);
		margin-bottom: var(--spacing-lg);
	}

	.sso-button {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--spacing-sm);
		padding: var(--spacing-sm) var(--spacing-md);
		background: var(--color-background);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		color: var(--color-text);
		font-weight: 500;
		cursor: pointer;
		transition: all var(--transition-fast);
	}

	.sso-button:hover:not(:disabled) {
		background: var(--color-surface-hover);
		transform: translateY(-2px);
		box-shadow: var(--shadow-sm);
	}

	.sso-button:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.pretend-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: var(--spacing-2xs) var(--spacing-sm);
		border-radius: var(--radius-sm);
		font-size: 0.625rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		line-height: 1;
		background: color-mix(in srgb, var(--color-warning) 16%, transparent);
		border: 1px solid color-mix(in srgb, var(--color-warning) 45%, var(--color-border));
		color: var(--color-text);
	}

	.pretend-pill.overlay {
		position: absolute;
		top: -0.45rem;
		right: -0.35rem;
		z-index: 2;
		pointer-events: none;
	}

	.divider {
		position: relative;
		text-align: center;
		margin: var(--spacing-lg) 0;
	}

	.divider::before {
		content: '';
		position: absolute;
		top: 50%;
		left: 0;
		right: 0;
		height: 1px;
		background: var(--color-border);
	}

	.divider span {
		position: relative;
		display: inline-block;
		padding: 0 var(--spacing-md);
		background: var(--color-surface);
		color: var(--color-text-secondary);
		font-size: 0.875rem;
	}

	.no-providers-message {
		text-align: center;
		color: var(--color-text-secondary);
		font-size: 0.875rem;
		padding: var(--spacing-md);
	}
</style>
