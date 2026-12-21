<script lang="ts">
	import { page } from '$app/stores';
	import { invalidateAll } from '$app/navigation';
	import { onMount, setContext } from 'svelte';
	import { detectBrowserTimeZone, TIME_ZONE_SOURCE_LABELS, TZ_COOKIE } from '$lib/utils/timezone';
	import { writable } from 'svelte/store';
	import PiiPrivacyToggle from '$lib/components/admin/PiiPrivacyToggle.svelte';
	import { heldPermissions } from '$lib/access/permissions';
	import type { LayoutData } from './$types';

	export let data: LayoutData;

	// A link shows only if this admin can use it, from the same permission list
	// the routes enforce (permissions.ts). Hiding a link is a courtesy, not
	// authorization: every load and API still guards itself. The Dashboard is
	// every admin's landing page; its stats are gated on `stats`. Settings,
	// Analytics and AI Keys stay with the owner and superadmins.
	$: held = new Set<string>(heldPermissions(data.user));
	$: navItems = [
		{ path: '/admin', label: 'Dashboard', icon: 'home' },
		...(data.canManageAnalytics
			? [
					{ path: '/admin/settings', label: 'Settings', icon: 'settings' },
					{ path: '/admin/settings/pricing', label: 'Regional Pricing', icon: 'chart' },
					{ path: '/admin/analytics', label: 'Analytics', icon: 'activity' },
					{ path: '/admin/ai-keys', label: 'AI Keys', icon: 'sparkles' },
					{ path: '/admin/scheduled-jobs', label: 'Scheduled Jobs', icon: 'clock' },
					{ path: '/admin/status', label: 'Status page', icon: 'activity' },
					{ path: '/admin/audit', label: 'Audit log', icon: 'activity' }
				]
			: []),
		{ path: '/admin/users', label: 'Users', icon: 'users', permission: 'users' },
		{ path: '/admin/cms', label: 'Content', icon: 'document', permission: 'cms' },
		{ path: '/admin/pages', label: 'Pages', icon: 'layout', permission: 'pages' },
		{ path: '/admin/redirects', label: 'Redirects', icon: 'link', permission: 'pages' },
		{ path: '/admin/early-access', label: 'Early access', icon: 'mail', permission: 'contact' },
		{ path: '/admin/subscribers', label: 'Subscribers', icon: 'mail', permission: 'contact' },
		// Recently deleted lists what the admin may restore: products, content or redirects.
		...(['shop', 'cms', 'pages'].some((area) => held.has(area))
			? [{ path: '/admin/trash', label: 'Recently deleted', icon: 'clock' }]
			: []),
		{ path: '/admin/products', label: 'Products', icon: 'bag', permission: 'shop' },
		{ path: '/admin/orders', label: 'Orders', icon: 'bag', permission: 'shop' },
		{ path: '/admin/auctions', label: 'Auctions', icon: 'bag', permission: 'shop' },
		{ path: '/admin/api-keys', label: 'API Keys', icon: 'key', permission: 'api-keys' },
		{
			path: '/admin/contact-form-submissions',
			label: 'Contact Forms',
			icon: 'mail',
			permission: 'contact'
		},
		{ path: '/admin/lighthouse', label: 'Lighthouse', icon: 'chart', permission: 'lighthouse' },
		// Owner-only: it shows where people signed in from.
		...(data.user?.isOwner || data.user?.isSuperAdmin
			? [{ path: '/admin/sign-ins', label: 'Sign-ins', icon: 'users' }]
			: [])
	].filter((item) => !('permission' in item) || held.has(item.permission as string));

	// PII reveal state shared with admin views via context. The store tracks the
	// server-provided value; toggling posts to the reveal endpoint and reloads so
	// server-masked pages re-render with the new state.
	const piiRevealed = writable(data.piiRevealed);
	$: piiRevealed.set(data.piiRevealed);

	async function toggleReveal() {
		const next = !data.piiRevealed;
		piiRevealed.set(next);
		await fetch('/api/admin/pii-reveal', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ reveal: next })
		});
		await invalidateAll();
	}

	// The browser's own zone, read without asking (Intl needs no permission) and
	// handed to the server in a plain cookie so SSR can format in it. Rewritten
	// only when it differs. The server validates it and ignores it whenever the
	// site pins an explicit zone. Not HttpOnly on purpose: this script writes it.
	// It is never put in a URL. If the cookie was missing or stale and the site
	// follows the browser, reload the data once so the page re-renders in it.
	onMount(() => {
		const zone = detectBrowserTimeZone();
		if (!zone) return;
		const current = document.cookie
			.split('; ')
			.find((c) => c.startsWith(`${TZ_COOKIE}=`))
			?.slice(TZ_COOKIE.length + 1);
		if (current !== undefined && decodeURIComponent(current) === zone) return;
		const secure = location.protocol === 'https:' ? '; Secure' : '';
		document.cookie = `${TZ_COOKIE}=${encodeURIComponent(zone)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
		if (data.timeZoneSetting === 'auto' && data.timeZone !== zone) void invalidateAll();
	});

	setContext('piiRevealed', piiRevealed);
	setContext('canRevealPii', data.canRevealPii);
	setContext('toggleReveal', toggleReveal);
</script>

<div class="admin-layout">
	<aside class="admin-sidebar">
		<h2 class="admin-title">Admin Settings</h2>
		<nav class="admin-nav" aria-label="Admin sections">
			{#each navItems as item}
				<a
					href={item.path}
					class="nav-item"
					class:active={$page.url.pathname === item.path}
					aria-current={$page.url.pathname === item.path ? 'page' : undefined}
				>
					{#if item.icon === 'home'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
							<polyline points="9 22 9 12 15 12 15 22" />
						</svg>
					{:else if item.icon === 'layout'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<rect x="3" y="3" width="18" height="18" rx="2" />
							<line x1="3" y1="9" x2="21" y2="9" />
							<line x1="9" y1="21" x2="9" y2="9" />
						</svg>
					{:else if item.icon === 'bag'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
							<path d="M3 6h18" />
							<path d="M16 10a4 4 0 0 1-8 0" />
						</svg>
					{:else if item.icon === 'link'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
							<path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
						</svg>
					{:else if item.icon === 'key'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<circle cx="7.5" cy="15.5" r="4.5" />
							<path d="M10.7 12.3 21 2M16 7l3 3M18 5l2 2" />
						</svg>
					{:else if item.icon === 'users'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
							<circle cx="9" cy="7" r="4" />
							<path d="M23 21v-2a4 4 0 0 0-3-3.87" />
							<path d="M16 3.13a4 4 0 0 1 0 7.75" />
						</svg>
					{:else if item.icon === 'settings'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<circle cx="12" cy="12" r="3" />
							<path
								d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
							/>
						</svg>
					{:else if item.icon === 'sparkles'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<path d="M12 3v18m0-18l-3 3m3-3l3 3M3 12h18M3 12l3-3m-3 3l3 3m12-3l-3-3m3 3l-3 3" />
						</svg>
					{:else if item.icon === 'document'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
							<polyline points="14 2 14 8 20 8" />
							<line x1="16" y1="13" x2="8" y2="13" />
							<line x1="16" y1="17" x2="8" y2="17" />
							<polyline points="10 9 9 9 8 9" />
						</svg>
					{:else if item.icon === 'mail'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
							<polyline points="22,6 12,13 2,6" />
						</svg>
					{:else if item.icon === 'chart'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<line x1="3" y1="21" x2="21" y2="21" />
							<rect x="5" y="12" width="3.5" height="6" />
							<rect x="10.25" y="7" width="3.5" height="11" />
							<rect x="15.5" y="14" width="3.5" height="4" />
						</svg>
					{:else if item.icon === 'activity'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
						</svg>
					{:else if item.icon === 'clock'}
						<svg
							class="nav-icon"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						>
							<circle cx="12" cy="12" r="9" />
							<polyline points="12 7 12 12 15 14" />
						</svg>
					{/if}
					<span>{item.label}</span>
				</a>
			{/each}
			<PiiPrivacyToggle />
		</nav>
		<p
			class="admin-clock"
			data-testid="admin-clock"
			title="Times in admin views use this time zone"
		>
			Times shown in <strong>{data.timeZoneLabel}</strong>
			<span class="clock-why">{TIME_ZONE_SOURCE_LABELS[data.timeZoneSource]}</span>
			<a href="/profile#time-zone" class="clock-change">Change my time zone</a>
		</p>
	</aside>
	<div class="admin-content">
		<slot />
	</div>
</div>

<style>
	.admin-layout {
		--admin-sidebar-width: 17rem;
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-height: calc(100vh - 64px);
		background: var(--color-background);
	}

	.admin-sidebar {
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-border);
		padding: var(--spacing-md);
	}

	.admin-title {
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--color-text);
		margin-bottom: var(--spacing-xl);
	}

	.admin-clock {
		margin-top: var(--spacing-lg);
		font-size: 0.8125rem;
		color: var(--color-text-secondary);
		line-height: 1.4;
	}

	.admin-clock strong {
		color: var(--color-text);
		font-weight: 600;
		display: block;
	}

	.clock-change {
		display: inline-block;
		margin-top: var(--spacing-xs);
		color: var(--color-primary);
	}

	.clock-why {
		display: block;
	}

	.admin-nav {
		display: flex;
		flex-direction: row;
		gap: var(--spacing-sm);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scrollbar-width: thin;
		padding-bottom: var(--spacing-xs);
	}

	.nav-item {
		display: flex;
		align-items: center;
		gap: var(--spacing-sm);
		flex: 0 0 auto;
		min-width: max-content;
		padding: var(--spacing-md);
		border-radius: var(--radius-md);
		color: var(--color-text-secondary);
		text-decoration: none;
		transition: all var(--transition-fast);
	}

	.nav-item:hover {
		background: var(--color-background);
		color: var(--color-text);
	}

	.nav-item.active {
		background: var(--color-primary-solid);
		color: var(--color-on-solid);
	}

	.nav-icon {
		flex-shrink: 0;
	}

	.admin-content {
		min-width: 0;
		padding: var(--spacing-lg) var(--spacing-md) var(--spacing-2xl);
	}

	@media (min-width: 768px) {
		.admin-layout {
			grid-template-columns: var(--admin-sidebar-width) minmax(0, 1fr);
			align-items: start;
		}

		.admin-layout::before {
			content: '';
			position: absolute;
			inset: 0 auto 0 0;
			width: var(--admin-sidebar-width);
			background: var(--color-surface);
			border-right: 1px solid var(--color-border);
			pointer-events: none;
		}

		.admin-sidebar {
			position: sticky;
			top: calc(64px + var(--spacing-lg));
			align-self: start;
			max-height: calc(100dvh - 64px - (var(--spacing-lg) * 2));
			overflow-y: auto;
			background: transparent;
			border-bottom: none;
			padding: var(--spacing-xl) var(--spacing-lg);
		}

		.admin-nav {
			flex-direction: column;
			overflow: visible;
			padding-bottom: 0;
		}

		.nav-item {
			width: 100%;
		}

		.admin-content {
			/* Fills the grid column. A 1200px cap used to live here, which left a
			   wide monitor mostly empty — the admin tables and stat panels are
			   auto-fit grids that use the room, not prose that needs a measure. */
			width: 100%;
			padding: var(--spacing-xl) clamp(var(--spacing-lg), 3vw, var(--spacing-2xl))
				var(--spacing-2xl);
		}
	}
</style>
