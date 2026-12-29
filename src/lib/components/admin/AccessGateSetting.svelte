<script lang="ts">
	import { invalidateAll } from '$app/navigation';

	export let allowSignups = true;
	/** One address per line (or comma separated). Empty means everyone may sign in. */
	export let loginAllowlist = '';
	/** True when an environment variable fixes the policy: the form is read-only. */
	export let pinned = false;
	export let canEdit = false;

	let saving = false;
	let message = '';
	let failed = false;

	async function save() {
		saving = true;
		message = '';
		failed = false;
		try {
			const res = await fetch('/api/admin/settings/access', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ allowSignups, loginAllowlist })
			});
			if (!res.ok) {
				const err = (await res.json().catch(() => null)) as { message?: string } | null;
				failed = true;
				message = err?.message ?? 'Could not save.';
				return;
			}
			message = 'Saved.';
			await invalidateAll();
		} catch {
			failed = true;
			message = 'Could not reach the site. Nothing was saved.';
		} finally {
			saving = false;
		}
	}
</script>

<section class="access" aria-labelledby="access-heading" data-testid="access-gate-setting">
	<h2 id="access-heading">Sign-up and sign-in access</h2>
	<p class="hint">
		Open by default. The owner can always sign in. People who already have a session are not signed
		out.
	</p>
	<fieldset disabled={!canEdit || pinned || saving}>
		<legend class="visually-hidden">Access</legend>
		<label class="choice">
			<input type="checkbox" bind:checked={allowSignups} />
			Anyone may create an account
		</label>
		<label class="field">
			Sign-in allowlist (one email per line; empty lets everyone sign in)
			<textarea rows="4" bind:value={loginAllowlist} spellcheck="false" maxlength="8000"></textarea>
		</label>
	</fieldset>
	{#if pinned}
		<p class="hint">
			The policy is fixed by the <code>ALLOW_SIGNUPS</code> or <code>LOGIN_ALLOWLIST</code> environment
			variable. Change it there.
		</p>
	{:else if canEdit}
		<button type="button" class="save" on:click={save} disabled={saving}>Save access</button>
	{:else}
		<p class="hint">Only the owner can change this.</p>
	{/if}
	{#if message}
		<p class="msg" class:failed role={failed ? 'alert' : 'status'}>{message}</p>
	{/if}
</section>

<style>
	.access {
		display: grid;
		gap: var(--spacing-sm);
		padding: var(--spacing-lg);
		margin-bottom: var(--spacing-xl);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
	}
	h2 {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 600;
		color: var(--color-text);
	}
	.hint,
	.msg {
		margin: 0;
		color: var(--color-text-secondary);
	}
	.msg.failed {
		color: var(--color-error, var(--color-text));
	}
	fieldset {
		display: grid;
		gap: var(--spacing-sm);
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	.choice {
		display: flex;
		gap: var(--spacing-sm);
		color: var(--color-text);
	}
	.field {
		display: grid;
		gap: var(--spacing-xs);
		font-weight: 600;
		color: var(--color-text);
		max-width: 32rem;
	}
	textarea {
		padding: var(--spacing-sm);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-background);
		color: var(--color-text);
		font: inherit;
	}
	.save {
		justify-self: start;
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
	.save:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}
</style>
