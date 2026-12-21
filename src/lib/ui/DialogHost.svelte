<!--
	DialogHost — mount once in the root layout. Shows what confirmDialog(), promptDialog() and
	alertDialog() ask for, one at a time, on the AlertDialog. See `./dialogs.ts`.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import AlertDialog from './AlertDialog.svelte';
	import { activeDialog, confirmTextMatches, settleDialog } from './dialogs';
	import { isImeComposing } from './ime';
	import { uid } from './logic';

	const id = uid('dialog-host');
	let typed = '';
	let lastId = 0;
	let input: HTMLInputElement | undefined;

	// A new request starts with an empty (or default) field.
	$: if ($activeDialog && $activeDialog.id !== lastId) {
		lastId = $activeDialog.id;
		typed = $activeDialog.kind === 'prompt' ? ($activeDialog.defaultValue ?? '') : '';
		if ($activeDialog.kind !== 'alert') tick().then(() => input?.focus());
	}

	$: request = $activeDialog;
	$: error = request?.kind === 'prompt' && request.validate ? request.validate(typed) : '';
	$: needsText = request?.kind === 'confirm' ? request.confirmText : undefined;
	$: disabled = Boolean(error) || !confirmTextMatches(needsText, typed);

	function confirm() {
		if (!request) return;
		settleDialog(request.kind === 'prompt' ? typed : request.kind === 'confirm' ? true : undefined);
	}

	function cancel() {
		if (!request) return;
		settleDialog(request.kind === 'prompt' ? null : request.kind === 'confirm' ? false : undefined);
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' || isImeComposing(event) || disabled) return;
		event.preventDefault();
		confirm();
	}
</script>

{#if request}
	{#key request.id}
		<AlertDialog
			open
			title={request.title}
			description={request.description ?? ''}
			confirmLabel={request.confirmLabel ?? (request.kind === 'alert' ? 'OK' : 'Confirm')}
			cancelLabel={request.kind === 'alert' ? '' : (request.cancelLabel ?? 'Cancel')}
			tone={request.tone ?? 'default'}
			showCancel={request.kind !== 'alert'}
			confirmDisabled={disabled}
			focusSlot={request.kind !== 'alert' && (request.kind === 'prompt' || Boolean(needsText))}
			on:confirm={confirm}
			on:cancel={cancel}
		>
			{#if request.kind === 'prompt' || needsText}
				<label class="dialog-host__field" for="{id}-input">
					{#if request.kind === 'prompt'}
						{request.label ?? 'Value'}
					{:else}
						Type <strong>{needsText}</strong> to confirm
					{/if}
				</label>
				<input
					bind:this={input}
					id="{id}-input"
					class="dialog-host__input"
					type="text"
					autocomplete="off"
					placeholder={request.kind === 'prompt' ? (request.placeholder ?? '') : (needsText ?? '')}
					aria-invalid={error ? 'true' : undefined}
					aria-describedby={error ? `${id}-error` : undefined}
					bind:value={typed}
					on:keydown={onKeydown}
				/>
				{#if error}<p id="{id}-error" class="dialog-host__error" role="alert">{error}</p>{/if}
			{/if}
		</AlertDialog>
	{/key}
{/if}

<style>
	.dialog-host__field {
		display: block;
		margin-bottom: var(--spacing-xs);
		font-weight: 600;
	}

	.dialog-host__input {
		width: 100%;
		padding: var(--spacing-sm) var(--spacing-smd);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
	}

	.dialog-host__input:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 1px;
	}

	.dialog-host__error {
		margin: var(--spacing-xs) 0 0;
		color: var(--color-danger);
		font-size: 0.875rem;
	}
</style>
