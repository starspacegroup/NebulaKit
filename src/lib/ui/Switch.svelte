<!--
	Switch — an on/off setting that takes effect immediately. A real checkbox
	with role="switch", so it is a form control, keyboard-operable with Space,
	and announced as on or off.

	Unsaved changes. The switch always flips at once, so the screen shows what
	the person chose. When that choice has not been saved yet, say so:

	  <Switch label="Show" bind:checked={show} saved={savedShow} />

	`saved` is the value that is stored. While `checked` differs from it the
	switch is marked: a dashed ring around the track and a dot on its corner
	(a shape cue, so colour is not the only one), `title` text, and "Changed,
	not saved yet" for a screen reader. Set `saved` again after the save and the
	mark goes. Where you do not track the stored value, pass `unsaved` instead.
-->
<script lang="ts" context="module">
	let counter = 0;
</script>

<script lang="ts">
	export let label: string;
	export let checked = false;
	export let disabled = false;
	export let name: string | undefined = undefined;
	/** The stored value. A difference from `checked` marks the switch as unsaved. */
	export let saved: boolean | undefined = undefined;
	/** Mark the switch as unsaved when the stored value is not tracked here. */
	export let unsaved = false;
	/** What the mark says. Shown as the tooltip and read out. */
	export let unsavedText = 'Changed, not saved yet';

	const hintId = `switch-hint-${++counter}`;
	$: pending = unsaved || (saved !== undefined && saved !== checked);
</script>

<label
	class="switch"
	class:switch--disabled={disabled}
	class:switch--unsaved={pending}
	title={pending ? unsavedText : undefined}
>
	<input
		type="checkbox"
		role="switch"
		bind:checked
		{disabled}
		{name}
		aria-describedby={pending ? hintId : undefined}
		on:change
	/>
	<span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
	<span>{label}</span>
</label>
{#if pending}<span class="switch__hint" id={hintId}>{unsavedText}</span>{/if}

<style>
	.switch {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: var(--spacing-sm);
		cursor: pointer;
		color: var(--color-text);
	}

	.switch input {
		position: absolute;
		width: 2.5rem;
		height: 1.5rem;
		margin: 0;
		opacity: 0;
		cursor: inherit;
	}

	.switch__track {
		position: relative;
		display: inline-flex;
		align-items: center;
		width: 2.5rem;
		height: 1.5rem;
		padding: var(--spacing-xs);
		box-sizing: border-box;
		border-radius: 999px;
		background: var(--color-border);
		transition: background-color var(--transition-fast);
	}

	.switch__thumb {
		width: 1.125rem;
		height: 1.125rem;
		border-radius: 50%;
		background: var(--color-background);
		box-shadow: var(--shadow-sm);
		transition: transform var(--transition-fast);
	}

	.switch input:checked + .switch__track {
		background: var(--color-primary-solid);
	}

	.switch input:checked + .switch__track .switch__thumb {
		transform: translateX(1rem);
		background: var(--color-on-solid);
	}

	.switch input:focus-visible + .switch__track {
		outline: 2px solid var(--color-primary);
		outline-offset: 2px;
	}

	/* Read out with the switch, never drawn. It sits outside the label so the name stays "Dark mode". */
	.switch__hint {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	/* Unsaved: a dashed ring and a dot, in the amber that reads as text on this ground. */
	.switch--unsaved .switch__track {
		outline: 2px dashed var(--color-warning-text);
		outline-offset: 2px;
	}

	.switch--unsaved .switch__track::after {
		content: '';
		position: absolute;
		top: calc(var(--spacing-xs) * -1);
		right: calc(var(--spacing-xs) * -1);
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--color-warning-text);
	}

	.switch--unsaved input:focus-visible + .switch__track {
		outline-style: solid;
	}

	.switch--disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	@media (prefers-reduced-motion: reduce) {
		.switch__thumb,
		.switch__track {
			transition: none;
		}
	}
</style>
