<!--
	One in the root layout: takes a new deploy of the app without losing anything (docs/UPDATES.md).
	SvelteKit says when there is a new build; $lib/updates/policy.ts says when to load it.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { updated } from '$app/stores';
	import { confirmDialog } from '$lib/ui/dialogs';
	import { toast } from '$lib/ui/toast';
	import { isHeld, trackEdits } from '$lib/updates/guards';
	import { handleChunkError } from '$lib/updates/chunk';
	import { createUpdater } from '$lib/updates/updater';

	/** How often a visible page asks. */
	export let intervalMs = 60_000;
	/** Tests pass their own; a real page reloads itself. */
	export let reload: () => void = () => window.location.reload();
	export let load: (href: string) => void = (href) => window.location.assign(href);

	const updater = createUpdater({
		check: () => updated.check(),
		held: () => isHeld(document),
		reload: () => reload(),
		load: (href) => load(href),
		offer: (updateNow) =>
			toast.info('A new version is ready.', {
				duration: 0,
				action: { label: 'Update now', onClick: updateNow }
			}),
		confirm: () =>
			confirmDialog({
				title: 'Update and lose unsaved work?',
				description: 'Something on this page is not saved. Updating now throws it away.',
				confirmLabel: 'Update anyway',
				tone: 'danger'
			})
	});

	beforeNavigate((navigation) => {
		if (updater.navigate(navigation)) navigation.cancel();
	});

	onMount(() => {
		const stopTracking = trackEdits(document);
		// Also true when SvelteKit's own polling or a failed load found the new build first.
		const unsubscribe = updated.subscribe((isNew) => {
			if (isNew) updater.setReady();
		});
		const onVisibility = () => void updater.visibility(document.hidden);
		const onOnline = () => void updater.poll();
		const onPreloadError = (event: Event) =>
			handleChunkError(event, {
				held: () => isHeld(document),
				online: () => navigator.onLine,
				storage: () => window.sessionStorage,
				reload: () => reload(),
				offer: () => updater.setReady()
			});
		const timer = setInterval(() => {
			if (!document.hidden) void updater.poll();
		}, intervalMs);
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('online', onOnline);
		window.addEventListener('vite:preloadError', onPreloadError);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('online', onOnline);
			window.removeEventListener('vite:preloadError', onPreloadError);
			unsubscribe();
			stopTracking();
		};
	});
</script>
