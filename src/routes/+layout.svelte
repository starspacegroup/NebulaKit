<script lang="ts">
	import { DialogHost, ShortcutHelp, Toaster } from '$lib/ui';
	import { createShortcuts, type ShortcutRow } from '$lib/ui/shortcuts';
	import { appShortcuts } from '$lib/app-shortcuts';
	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import CommandPalette from '$lib/components/CommandPalette.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import ImpersonationBanner from '$lib/components/ImpersonationBanner.svelte';
	import GoogleAnalytics from '$lib/components/GoogleAnalytics.svelte';
	import Navigation from '$lib/components/Navigation.svelte';
	import UpdateWatcher from '$lib/components/UpdateWatcher.svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { focusAfterNavigation } from '$lib/utils/a11y';
	import { syncThemeColor } from '$lib/utils/theme-color';
	import { takeNext } from '$lib/utils/after-login';
	import { showCommandPalette, toggleCommandPalette } from '$lib/stores/commandPalette';
	import { resolvedTheme, themePreference } from '$lib/stores/theme';
	import { registerWebMcpTools } from '$lib/webmcp';
	import { onMount } from 'svelte';
	import { syncServiceWorker } from '$lib/utils/offline';
	import { site } from '$lib/site.config';
	import '../app.css';
	import type { PageData } from './$types';

	export let data: PageData;

	// Pages where we don't show the footer (full-screen experiences)
	$: hideFooter =
		$page.url.pathname.startsWith('/chat') ||
		$page.url.pathname.startsWith('/admin') ||
		$page.url.pathname.startsWith('/setup');

	$: commandPaletteProps = {
		hasAIProviders: data.hasAIProviders,
		isAuthenticated: Boolean(data.user),
		canAccessAdmin,
		cmsCommands: data.cmsPaletteItems
	} as Record<string, unknown>;

	// After a client-side navigation, move focus to the new page's <h1> (or <main>) so a
	// keyboard or screen-reader user starts at the new content instead of in the old nav.
	// The first load (`enter`) keeps the browser's own focus handling.
	afterNavigate(({ type }) => {
		if (type !== 'enter') focusAfterNavigation(document);
	});

	// Subscribe to theme changes and apply to DOM
	if (browser) {
		resolvedTheme.subscribe((theme) => {
			document.documentElement.setAttribute('data-theme', theme);
			syncThemeColor();
		});
	}

	let shortcuts: ReturnType<typeof createShortcuts> | null = null;
	let helpOpen = false;
	let helpGroups: { group: string; items: ShortcutRow[] }[] = [];

	function syncShortcuts() {
		if (!shortcuts) return;
		shortcuts.set(
			appShortcuts({
				togglePalette: toggleCommandPalette,
				openHelp: () => (helpOpen = true),
				go: (path) => goto(path),
				canAccessAdmin,
				dialogOpen: () => document.querySelector('dialog[open]') !== null
			})
		);
		helpGroups = shortcuts.list();
	}

	$: canAccessAdmin = Boolean(data.user?.isAdmin || data.user?.isOwner || data.user?.isSuperAdmin);
	$: if (shortcuts) {
		canAccessAdmin;
		syncShortcuts();
	}

	onMount(() => {
		// Offline support is opt-in (docs/OFFLINE.md); with it off this removes any old worker.
		void syncServiceWorker(site.offline, navigator, window.caches, site.slug);

		requestAnimationFrame(() => {
			document.documentElement.classList.remove('theme-preload');
		});

		// Signed in via GitHub/Discord after a page asked to come back
		// (/auth/login?next=/shop/…): go there now. See $lib/utils/after-login.ts.
		if (data.user && !$page.url.pathname.startsWith('/auth/')) {
			const next = takeNext();
			if (next && next !== $page.url.pathname) {
				window.location.assign(next);
				return;
			}
		}

		// WebMCP (docs/AGENT_READINESS.md): offer this site's read/navigate actions
		// to an in-browser AI agent. No-ops on browsers without the API, which is
		// currently almost all of them.
		registerWebMcpTools({
			origin: $page.url.origin,
			// Read lazily so an agent calling the tool later sees current data.
			items: () => data.cmsPaletteItems ?? [],
			navigate: (path) => goto(path),
			setTheme: (theme) => themePreference.set(theme)
		});

		// One shortcut table (src/lib/app-shortcuts.ts): Ctrl/Cmd+K, ?, g-chords, Escape layers.
		shortcuts = createShortcuts();
		syncShortcuts();
		const handleKeydown = (e: KeyboardEvent) => {
			shortcuts?.handle(e);
		};

		window.addEventListener('keydown', handleKeydown);
		return () => window.removeEventListener('keydown', handleKeydown);
	});

	// Viewport beacon (admin stats "Viewports" card; docs/ADMIN_STATS.md).
	// Reports the bucketed window width once per session — viewport is the one
	// audience dimension request headers can't supply. Cookieless: the server
	// stores only a daily bucket counter. Admin/setup surfaces are excluded, the
	// same way the page-view hook excludes them.
	if (browser) {
		try {
			const path = window.location.pathname;
			const excluded = path.startsWith('/admin') || path.startsWith('/setup');
			if (!excluded && !sessionStorage.getItem('nk-vp-sent')) {
				sessionStorage.setItem('nk-vp-sent', '1');
				fetch('/api/stats/viewport', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ width: window.innerWidth }),
					keepalive: true
				}).catch(() => {});
			}
		} catch {
			// sessionStorage unavailable (private-mode edge cases) — skip silently.
		}
	}
</script>

<div class="app">
	<a class="skip-link" href="#main">Skip to main content</a>
	<ImpersonationBanner user={data.user} />

	<Navigation user={data.user} onCommandPaletteClick={toggleCommandPalette} />

	<main id="main" tabindex="-1">
		<slot />
	</main>

	{#if !hideFooter}
		<Footer />
	{/if}

	<CommandPalette {...commandPaletteProps} bind:show={$showCommandPalette} />

	<!-- Toasts raised anywhere with toast.*() from $lib/ui. -->
	<Toaster />

	<!-- A new deploy is taken at a safe moment (docs/UPDATES.md). -->
	<UpdateWatcher />

	<!-- confirmDialog() / promptDialog() / alertDialog() from $lib/ui render here. -->
	<DialogHost />

	<!-- The "?" dialog: lists the table in src/lib/app-shortcuts.ts. -->
	<ShortcutHelp bind:open={helpOpen} groups={helpGroups} />

	<!-- Optional GA4 tag; renders nothing unless an owner connected one. -->
	<GoogleAnalytics measurementId={data.gaMeasurementId ?? null} />
</div>

<style>
	.app {
		display: flex;
		flex-direction: column;
		min-height: 100vh;
		min-height: 100dvh;
	}

	.skip-link {
		position: absolute;
		top: var(--spacing-sm);
		left: var(--spacing-sm);
		z-index: 1000;
		padding: var(--spacing-sm) var(--spacing-md);
		border-radius: var(--radius-sm);
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
		font-weight: 600;
		transform: translateY(-200%);
	}

	.skip-link:focus {
		transform: none;
	}

	main:focus {
		outline: none;
	}

	main {
		flex: 1;
		width: 100%;
		display: flex;
		flex-direction: column;
		padding-bottom: var(--spacing-2xl);
	}
</style>
