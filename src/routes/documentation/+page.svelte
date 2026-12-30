<script lang="ts">
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import { site } from '$lib/site.config';
	import { onMount } from 'svelte';

	// One entry per section, in reading order. The nav is built from the same ids
	// the page renders, so a section that is not on the page cannot be linked.
	type DocGroup = {
		id: string;
		label: string;
		blurb: string;
		items: { id: string; label: string }[];
	};

	// The one list that drives the sidebar and the scroll-spy. Keep it in the same
	// order as the sections below; a test checks that they agree.
	const groups: DocGroup[] = [
		{
			id: 'get-started',
			label: 'Get started',
			blurb: 'Create the project, run it locally, and see what ships.',
			items: [
				{ id: 'start-here', label: 'Start here' },
				{ id: 'quick-start', label: 'Quick start' },
				{ id: 'feature-overview', label: 'What you get' },
				{ id: 'how-to-use', label: 'How to use the app' }
			]
		},
		{
			id: 'build',
			label: 'Build with it',
			blurb: 'The UI kit, modules, and the storefront you extend.',
			items: [
				{ id: 'ui-kit', label: 'UI kit' },
				{ id: 'modules', label: 'Modules' },
				{ id: 'drag-and-drop', label: 'Drag and drop' },
				{ id: 'shop-pages-api', label: 'Shop, pages and API' },
				{ id: 'google-listings', label: 'Google Listings' },
				{ id: 'auctions', label: 'Auctions' },
				{ id: 'ai-workflow', label: 'Working with AI' },
				{ id: 'client-helpers', label: 'Client helpers and offline' }
			]
		},
		{
			id: 'operate',
			label: 'Run your site',
			blurb: 'Sign-in, roles, and everything an admin watches.',
			items: [
				{ id: 'auth-and-setup', label: 'Sign-in and setup' },
				{ id: 'roles-permissions', label: 'Roles and permissions' },
				{ id: 'access-gate', label: 'Sign-up and sign-in access' },
				{ id: 'early-access', label: 'Early-access waitlist' },
				{ id: 'contact-messages', label: 'Contact messages' },
				{ id: 'cms-content-loss', label: 'CMS content-loss guard' },
				{ id: 'impersonation', label: 'Signing in as a user' },
				{ id: 'origin-guard', label: 'Cross-site write guard' },
				{ id: 'secrets-at-rest', label: 'Secrets at rest' },
				{ id: 'admin-analytics', label: 'Admin analytics' },
				{ id: 'admin-time-zone', label: 'Time zone' },
				{ id: 'audit-log', label: 'Audit log' },
				{ id: 'sign-in-tracking', label: 'Sign-in tracking' },
				{ id: 'lighthouse', label: 'Lighthouse' },
				{ id: 'scheduled-jobs', label: 'Scheduled jobs' },
				{ id: 'agent-readiness', label: 'Agent readiness' }
			]
		},
		{
			id: 'ship',
			label: 'Ship it',
			blurb: 'Bindings, migrations, deployment, and what to do when it breaks.',
			items: [
				{ id: 'cloudflare-bindings', label: 'Cloudflare bindings' },
				{ id: 'database-migrations', label: 'Database migrations' },
				{ id: 'deployment', label: 'Deployment' },
				{ id: 'troubleshooting', label: 'Troubleshooting' }
			]
		},
		{
			id: 'reference',
			label: 'Reference',
			blurb: 'Commands, tests, layout, and links.',
			items: [
				{ id: 'commands', label: 'Commands' },
				{ id: 'testing', label: 'Testing' },
				{ id: 'project-structure', label: 'Project structure' },
				{ id: 'references', label: 'References' },
				{ id: 'contributing', label: 'Contributing' }
			]
		}
	];

	const sectionLabels: Record<string, string> = Object.fromEntries(
		groups.flatMap((g) => g.items.map((i) => [i.id, i.label]))
	);

	let active = $state('start-here');
	let navOpen = $state(false);
	const currentLabel = $derived(sectionLabels[active] ?? 'Start here');

	function closeNav() {
		navOpen = false;
	}

	// Scroll-spy: the active section is the last one whose top has passed a line
	// just under the sticky headers. The URL hash seeds it on first paint.
	onMount(() => {
		const ids = Object.keys(sectionLabels);
		const fromHash = decodeURIComponent(location.hash.slice(1));
		if (ids.includes(fromHash)) active = fromHash;

		let frame = 0;
		const update = () => {
			frame = 0;
			let current = ids[0];
			for (const id of ids) {
				const el = document.getElementById(id);
				if (el && el.getBoundingClientRect().top <= 170) current = id;
			}
			active = current;
		};
		const onScroll = () => {
			if (!frame) frame = requestAnimationFrame(update);
		};
		update();
		window.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			window.removeEventListener('scroll', onScroll);
			if (frame) cancelAnimationFrame(frame);
		};
	});
	import CodeBlock from '$lib/ui/CodeBlock.svelte';

	type QuickStartLine =
		| { kind: 'blank' }
		| { kind: 'comment'; text: string }
		| { kind: 'command'; bin: string; args: string };

	const quickStartCommands = `# Install dependencies
bun install

# Start development server
bun run dev

# Apply local D1 migrations
bun run db:migrate:local

# Build for production
bun run build

# Type-check and tests
bun run check
bun run test

# Coverage report
bun run test:coverage

# Deploy to Cloudflare Pages
bun run deploy`;

	function parseQuickStartLines(commands: string): QuickStartLine[] {
		return commands.split('\n').map((line) => {
			const trimmed = line.trim();

			if (!trimmed) {
				return { kind: 'blank' };
			}

			if (trimmed.startsWith('#')) {
				return { kind: 'comment', text: trimmed.slice(1).trim() };
			}

			const [bin = '', ...rest] = trimmed.split(/\s+/);
			return { kind: 'command', bin, args: rest.join(' ') };
		});
	}

	const highlightedQuickStartLines = parseQuickStartLines(quickStartCommands);
</script>

<SharingMeta
	title="Documentation"
	description="NebulaKit documentation: accurate setup, development, testing, and deployment guidance for every user."
/>

<div class="docs-page">
	<div class="docs-container">
		<header class="docs-header">
			<h1>NebulaKit Documentation</h1>
			<p class="docs-intro">
				Single source of truth for setup, development, and deployment. This page is intentionally
				detailed so you can move from first run to production without guesswork.
			</p>
		</header>

		<aside class="docs-sidebar">
			<button
				type="button"
				class="docs-nav-toggle"
				aria-expanded={navOpen}
				aria-controls="docs-nav"
				onclick={() => (navOpen = !navOpen)}
			>
				<span>On this page</span>
				<span class="docs-nav-current">{currentLabel}</span>
			</button>
			<nav class="docs-nav" aria-label="Documentation navigation" id="docs-nav" data-open={navOpen}>
				{#each groups as group, gi}
					<div class="docs-nav-group">
						<p class="docs-nav-label">
							<span aria-hidden="true">{String(gi + 1).padStart(2, '0')}</span>
							{group.label}
						</p>
						<ul>
							{#each group.items as item}
								<li>
									<a
										href="#{item.id}"
										class:active={active === item.id}
										aria-current={active === item.id ? 'location' : undefined}
										onclick={closeNav}>{item.label}</a
									>
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			</nav>
		</aside>

		<div class="docs-tiles">
			<a class="docs-tile" href="#start-here"><span>New here?</span><strong>Start here</strong></a>
			<a class="docs-tile" href="#quick-start"><span>Run it</span><strong>Quick start</strong></a>
			<a class="docs-tile" href="#deployment"><span>Go live</span><strong>Deployment</strong></a>
			<a class="docs-tile" href="#troubleshooting"
				><span>Stuck?</span><strong>Troubleshooting</strong></a
			>
		</div>

		<div class="docs-group" id="group-get-started">
			<p class="docs-group-label"><span aria-hidden="true">01</span> Get started</p>
			<p class="docs-group-blurb">Create the project, run it locally, and see what ships.</p>
		</div>

		<section id="start-here" class="docs-section">
			<h2>Start Here</h2>
			<p>
				NebulaKit is a SvelteKit starter template for Cloudflare. Create your own repository with
				<strong>Use this template</strong>, then run <code>bun run customize</code> to rename the
				app, the slug, the dev port, and the Cloudflare resource names in one pass —
				<code>CUSTOMIZE.md</code> covers the steps a script cannot do.
			</p>
			<p>
				Start locally with an isolated D1 database, then connect the production Cloudflare resources
				only when you are ready to deploy.
			</p>
			<ol>
				<li>Create your repository from the template and run the customization pass.</li>
				<li>Install the frozen Bun dependency graph.</li>
				<li>Apply database migrations locally.</li>
				<li>Run the app and verify the setup, login, CMS, and chat surfaces.</li>
				<li>Configure OAuth and owner access through the setup flow.</li>
				<li>Keep every coverage metric at or above the enforced 95% floor.</li>
				<li>Create project-owned Cloudflare bindings before building or deploying remotely.</li>
			</ol>
		</section>

		<section id="quick-start" class="docs-section">
			<h2>Quick Start</h2>

			<p class="quickstart-recommendation">
				<a href="https://bun.sh" target="_blank" rel="noopener noreferrer">Bun</a> is the recommended
				default for this repository. Run the commands below, then open http://localhost:4277.
			</p>

			<div class="quickstart-shell">
				<div class="quickstart-toolbar">
					<div class="quickstart-tags" aria-label="Quick start status">
						<span class="quickstart-tag quickstart-tag--recommended">Package manager: Bun</span>
					</div>
				</div>

				<div class="quickstart-window" data-manager="bun">
					<div class="quickstart-window-header">
						<div class="window-controls" aria-hidden="true">
							<span class="window-dot"></span>
							<span class="window-dot"></span>
							<span class="window-dot"></span>
						</div>
						<p class="quickstart-window-title">terminal bun</p>
					</div>
					<pre class="quickstart-code"><code
							>{#each highlightedQuickStartLines as line}
								{#if line.kind === 'blank'}
									<span class="quickstart-line quickstart-line--blank"></span>
								{:else if line.kind === 'comment'}
									<span class="quickstart-line quickstart-line--comment"
										><span class="token-comment"># {line.text}</span></span
									>
								{:else}
									<span class="quickstart-line quickstart-line--command"
										><span class="token-prompt">$</span>
									<span class="token-bin">{line.bin}</span>{#if line.args}<span class="token-args"> {line.args}</span
											>{/if}</span
									>
								{/if}
							{/each}</code
						></pre>
				</div>
			</div>
		</section>

		<section id="feature-overview" class="docs-section">
			<h2>What You Get Out of the Box</h2>
			<p>
				NebulaKit integrates its main product surfaces as one Cloudflare-native application:
				identity, content management, AI workflows, administration, analytics, and agent-ready
				publishing.
			</p>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>Core App Shell</h3>
					<ul>
						<li>Keyboard-first navigation with command palette for fast route switching.</li>
						<li>Theme system with persistent light and dark preferences.</li>
						<li>Responsive layout, navigation, footer, and shared metadata components.</li>
						<li>
							A columned widget board with pointer, touch, and keyboard dragging — see
							<a href="#drag-and-drop">Drag and Drop</a>.
						</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Account and Admin Flow</h3>
					<ul>
						<li>Setup-first authentication flow for owner configuration.</li>
						<li>Login, signup, profile, reset, and admin routes are already scaffolded.</li>
						<li>
							<code>/admin</code> opens on the stats dashboard. <code>/admin/settings</code> holds
							the configuration summary, the <code>/reset</code> route switch, and the OAuth authentication
							keys.
						</li>
						<li>Cloudflare D1 and KV are used for setup state and application data.</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Content and AI Surfaces</h3>
					<ul>
						<li>
							Private CMS content types (<code>isPublic: false</code>) return <code>404</code> from
							public list/item routes and stay out of the sitemap; manage them under
							<code>/admin/cms</code>.
						</li>
						<li>
							Scheduled publishing: set an item to <strong>Published</strong> and pick a future
							<strong>Publish at</strong> time. It stays hidden from visitors, the sitemap and the
							command palette until that time, with no job to run. The admin list marks it
							<em>scheduled</em>. If the type uses timestamp proofs, the first visit after go-live
							starts the proof; an optional
							<code>POST /api/cron/publish-scheduled</code> (same <code>CRON_SECRET</code> bearer as
							the other cron routes) catches items nobody has opened. Details in
							<code>docs/CMS_SCHEDULING.md</code>.
						</li>
						<li>
							Chat exposes only enabled entries from its known model allowlist. Unknown or disabled
							models are rejected rather than forwarded to a provider.
						</li>
						<li>
							Voice transcripts and replies persist in the same conversation history as text chat.
						</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Contact Abuse Protection</h3>
					<p>
						Turnstile is optional only when both keys are absent. Set
						<code>TURNSTILE_SITE_KEY</code> and <code>TURNSTILE_SECRET_KEY</code> together to enable
						it; partial configuration fails closed so the browser and server cannot disagree. The
						widget is rendered explicitly by <code>use:turnstileWidget</code>
						(<code>src/lib/actions/turnstile.ts</code>), so it also appears when a visitor reaches
						the form by client-side navigation. Use that action on any new Turnstile form.
					</p>
				</div>
				<div class="callout-card">
					<h3>Analytics and Operations</h3>
					<ul>
						<li>
							First-party, cookie-free analytics at <code>/admin</code> — traffic, audience, and growth,
							with no third-party script.
						</li>
						<li>
							A Cloudflare plan-limit meter that projects whether today's traffic will exhaust your
							request allowance.
						</li>
						<li>Per-admin permission so operators can see stats without owner access.</li>
					</ul>
				</div>
			</div>
		</section>

		<section id="how-to-use" class="docs-section">
			<h2>How To Use the App</h2>
			<p>
				Use the app in this order if you want the least confusing first run. That sequence matches
				how the repo is structured and avoids most setup-related false alarms.
			</p>
			<ol>
				<li>
					Open <code>/setup</code> first on a fresh environment and configure owner credentials.
				</li>
				<li>Complete <code>/setup</code> before expecting sign-in or AI features to work.</li>
				<li>
					Sign in through <code>/auth/login</code> or create an account through
					<code>/auth/signup</code>.
				</li>
				<li>
					Open the command palette with Ctrl/Cmd + K to move between major routes quickly. On a
					phone, tap the search icon in the navbar or choose "Search &amp; commands" in the menu.
				</li>
				<li>
					Press <kbd>?</kbd> for the list of keyboard shortcuts. <kbd>g</kbd> then <kbd>h</kbd>,
					<kbd>d</kbd>, <kbd>c</kbd> or <kbd>m</kbd> jumps to Home, Documentation, Components or
					Modules (<kbd>a</kbd> for Admin); <kbd>Esc</kbd> closes one open layer at a time. Every
					shortcut lives in one table, <code>src/lib/app-shortcuts.ts</code>. The first Tab on any
					page reveals a "Skip to main content" link.
				</li>
				<li>
					Use <code>/chat</code> for AI interactions, <code>/profile</code> for account settings,
					and <code>/admin</code> for operator tasks.
				</li>
				<li>Use the theme toggle to verify light, dark, and system-preference presentation.</li>
			</ol>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>Common First-Run Checks</h3>
					<ul>
						<li>If auth looks broken, re-check setup lock state and provider credentials first.</li>
						<li>
							If chat is missing from navigation, verify AI provider configuration and route access.
						</li>
						<li>
							If admin tools are unavailable, confirm you are signed in as the configured owner.
						</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Where To Extend</h3>
					<ul>
						<li>Modify routes under <code>src/routes</code> when changing page behavior.</li>
						<li>Use <code>src/lib/components</code> for reusable UI and shell elements.</li>
						<li>
							Keep business logic in <code>src/lib/services</code> and shared helpers in
							<code>src/lib/utils</code>.
						</li>
					</ul>
				</div>
			</div>
		</section>

		<div class="docs-group" id="group-build">
			<p class="docs-group-label"><span aria-hidden="true">02</span> Build with it</p>
			<p class="docs-group-blurb">The UI kit, modules, and the storefront you extend.</p>
		</div>

		<section id="ui-kit" class="docs-section">
			<h2>UI Kit</h2>
			<p>
				Standard elements live in <code>src/lib/ui</code> and import from one place. Every one uses
				the theme's CSS variables only, works in light and dark, and is usable by keyboard. See them
				all running, with the code for each, at <a href="/components">/components</a>.
			</p>
			<CodeBlock
				language="ts"
				code={`import { Button, TextInput, Select, Dialog, Tabs, Table, toast } from '$lib/ui';`}
			/>
			<ul>
				<li>
					<strong>Actions</strong> — Button (four variants, three sizes, link form, loading state),
					ButtonGroup, Menu, DropdownMenu (checkbox and radio items), Command (a filterable command
					palette, inline or as a <kbd>Ctrl</kbd>+<kbd>K</kbd> dialog), Toggle and ToggleGroup.
				</li>
				<li>
					<strong>Forms</strong> — TextInput, Textarea, Select, Checkbox, RadioGroup, Switch,
					Slider, Combobox, Calendar, DatePicker, InputOTP, InputGroup, NumberInput, TagInput and
					FileDrop, all wired the way Field wires them: a real label, the hint and error in
					<code>aria-describedby</code>.
				</li>
				<li>
					<strong>Feedback</strong> — Alert, toasts, Badge, Progress, Spinner and Skeleton.
				</li>
				<li>
					<strong>Overlays</strong> — Dialog and AlertDialog (native <code>&lt;dialog&gt;</code>),
					Sheet (from any side, so also a drawer), Popover, HoverCard, Tooltip and ContextMenu.
				</li>
				<li>
					<strong>Navigation</strong> — Tabs, Accordion, Breadcrumbs, Pagination, Menubar, NavigationMenu,
					Sidebar and Stepper.
				</li>
				<li>
					<strong>Layout</strong> — Container, Stack, Separator, AspectRatio, ScrollArea, Resizable and
					Collapsible.
				</li>
				<li>
					<strong>Data display</strong> — Card, Item, Table, DataTable (search, sort, paging,
					selection), BarChart, LineChart and DonutChart (plain SVG, each with a hidden data table
					for screen readers), Stat, Carousel, Timeline, Avatar, AvatarGroup, Kbd, CodeBlock
					(highlighted code with a copy button; code samples use it, never a bare
					<code>&lt;pre&gt;</code>), Prose and EmptyState.
				</li>
			</ul>
			<p>
				That is every element shadcn/ui ships, and more. None of it needs a dependency beyond
				Svelte, and none of it is a paid add-on: the kit is MIT-licensed with the rest of the
				project.
			</p>
			<p>
				Toasts need one <code>{'<Toaster />'}</code>, which the root layout already renders. Raise
				one from anywhere with <code>toast.success('Saved')</code>; pass <code>0</code> as the duration
				to keep it until it is dismissed.
			</p>
			<p>
				The catalog is checked: a test fails when a component is added to <code>src/lib/ui</code>,
				or a widget is registered, without an entry in <code>src/lib/ui/catalog.ts</code>. Full
				reference: <code>docs/UI_KIT.md</code>.
			</p>
		</section>

		<section id="modules" class="docs-section">
			<h2>Modules</h2>
			<p>
				Where the UI kit gives you elements, modules give you the blocks every app ends up building.
				They live in <code>src/lib/modules</code>, are built from <code>$lib/ui</code>, and are
				shown running, with the accessibility behaviour each one keeps, at
				<a href="/modules">/modules</a>.
			</p>
			<CodeBlock
				language="ts"
				code={`import { SignInForm, PricingTable, DataGrid, KanbanBoard } from '$lib/modules';`}
			/>
			<ul>
				<li>
					<strong>Account</strong> &mdash; sign-in, sign-up, password reset, profile, sessions, two-factor.
				</li>
				<li>
					<strong>Settings</strong> &mdash; appearance, notifications, API keys, webhooks, cookie consent,
					privacy.
				</li>
				<li>
					<strong>Marketing</strong> &mdash; hero, pricing, comparison, FAQ, testimonials, footer, contact.
				</li>
				<li>
					<strong>App shell</strong> &mdash; app shell, notification center, global search, wizard, error
					states.
				</li>
				<li>
					<strong>Data &amp; teams</strong> &mdash; data grid, kanban, comments, files, calendar, tree,
					audit log.
				</li>
				<li>
					<strong>Commerce</strong> &mdash; billing, invoices, checkout, cart, reviews, status page, changelog.
				</li>
			</ul>
			<p>
				Each module takes its data and copy as props, emits events, and never fetches. All are
				mobile first from 320px, use CSS variables only, and work by keyboard and screen reader.
			</p>
		</section>

		<section id="drag-and-drop" class="docs-section">
			<h2>Drag and Drop</h2>
			<p>
				<code>&lt;WidgetBoard&gt;</code> takes a layout and a list of columns, and reports a new
				layout through <code>on:change</code>. It stores nothing itself, so where a layout is saved
				stays your decision.
			</p>
			<CodeBlock
				language="svelte"
				code={`<WidgetBoard bind:widgets {columns} on:change={(e) => save(e.detail.widgets)} />`}
			/>
			<p>
				Registering a widget takes three edits and none of them is the board: an entry in
				<code>src/lib/widgets/manifest.ts</code>, a line in
				<code>src/lib/widgets/index.ts</code>, and the component itself. The kit ships six standard
				widgets — stat, clock, checklist, meter, notes and links — all running at
				<a href="/components#widgets">/components</a>; delete the ones your app does not use. The
				two actions underneath the board — <code>use:draggable</code> and
				<code>use:dropzone</code> — work on any markup, so a sortable list or a nav reorder needs no board
				at all.
			</p>
			<h3>Keyboard control</h3>
			<p>
				Every pointer gesture has a keyboard equivalent, announced through a live region. Focus a
				drag handle, then:
			</p>
			<ul>
				<li><strong>Space or Enter</strong> — pick the widget up, and put it down again.</li>
				<li><strong>Arrow up and down</strong> — move it within its column.</li>
				<li><strong>Arrow left and right</strong> — move it to the column either side.</li>
				<li><strong>Escape</strong> — cancel, returning it to where it started.</li>
			</ul>
			<p>
				On a touchscreen, hold a handle briefly before dragging — a swipe stays a swipe, so the page
				still scrolls. Dragging near the top or bottom edge scrolls the page with you.
			</p>
			<h3>The rule that will bite you</h3>
			<p>
				A widget's stored state must be inert. A value that changes on a timer — a price, a clock, a
				connection count — goes out through the widget's <code>live</code> event and comes back in
				through the board's <code>live</code> prop; it must never be written into
				<code>widget.title</code>, which is persisted. Ignoring this is how a dashboard rewrites its
				whole layout every thirty seconds and burns a day's storage quota from one open tab.
			</p>
			<p>
				Full reference, including the reorder contract and the component checklist:
				<code>docs/WIDGET_BOARD.md</code>.
			</p>
		</section>

		<section id="shop-pages-api" class="docs-section">
			<h2>Shop, Pages and the Site API</h2>
			<p>
				Three packages live in <code>packages/</code>, each versioned on its own:
				<code>@nebulakit/commerce</code> (products, cart pricing, checkout, orders, Stripe,
				Printful),
				<code>@nebulakit/builder</code> (drag-and-drop pages stored as data), and
				<code>@nebulakit/security</code> (API keys). Security updates are forced to every site; the other
				two are opt-in.
			</p>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>Pages</h3>
					<p>
						Build pages at <code>/admin/pages</code>: drag blocks from the palette onto the page or
						into a Section or Column, reorder and nest them, edit each block's fields, hide a block
						on phones, tablets or desktops, preview at each width, and publish. Mouse, touch and
						keyboard all work: every drag has Add, Move up/down, Move in and Move out buttons, plus
						Alt+Arrow keys, and Undo and Redo (Ctrl/⌘+Z) cover every edit. A check list flags images
						without a description, skipped heading levels and vague link text. Published pages are
						served at <code>/p/[slug]</code> and listed in the sitemap. Every save that changes a
						page keeps a revision (the newest 50), listed under History in the editor and at
						<code>/api/v1/pages/[slug]/revisions</code>; restoring one is itself saved, so it can be
						undone. A page is a JSON document (format version 2: a tree of blocks), never code.
					</p>
				</div>
				<div class="callout-card">
					<h3>Storefront</h3>
					<p>
						Shoppers browse <code>/shop</code> and <code>/shop/[slug]</code>, add products to a cart
						kept in their browser, and check out at <code>/cart</code>. Prices, tax and shipping are
						always worked out on the server from the catalog; the cart only remembers what to ask
						for. Physical products ask for a shipping address. With Stripe configured the shopper
						pays by card right on <code>/cart</code> (Stripe's Payment Element, loaded from
						<code>js.stripe.com</code> only on that page), or on Stripe's hosted page when
						<code>CHECKOUT_MODE</code> is <code>hosted</code>; without it the order waits for a
						manual payment. Orders are listed at <code>/admin/orders</code>.
					</p>
				</div>
				<div class="callout-card">
					<h3>Wishlists</h3>
					<p>
						A signed-in user keeps lists at <code>/wishlists</code>: save the cart as a list, add a
						product from its page with a size or colour, mark what is most wanted, and share the
						list by its link, <code>/w/[token]</code>. Anyone with the link sees what is wanted and
						what is still unbought, and buys it with only an email. The list owner saves a delivery
						address once; it is sealed with the site's encryption key and copied only onto the
						order, so the buyer never sees it, Stripe never receives it and it is not in any buyer's
						receipt or tracking email. Owners choose the name and country buyers see and whether
						purchases stay a surprise. A list of only digital items needs no address, items can be
						added by pasting a product link, and a list can start from a past order. Agents can buy
						from a shared list with the <code>buy-a-gift-from-a-wishlist</code> skill. Needs
						migration <code>0038</code>. Details:
						<code>docs/WISHLISTS.md</code>.
					</p>
				</div>
				<div class="callout-card">
					<h3>Regional pricing</h3>
					<p>
						<code>/admin/settings/pricing</code> lowers prices for shoppers in countries where money
						buys more, using a World Bank price level table shipped with the kit. It is off until
						you turn it on, and it only ever lowers a price. Set how much of the gap to pass on, the
						largest discount, which products it covers (digital only by default) and per-country
						overrides, and preview any country before saving. An order takes the least generous
						country among the one Cloudflare sees and the shipping address, so a VPN alone earns
						nothing. The cart shows the server's quoted total (<code
							>POST /api/v1/checkout/quote</code
						>) and each order records the multiplier and countries used. Settings are also at
						<code>GET/PUT /api/v1/pricing</code>, with scopes
						<code>pricing:read</code> and <code>pricing:write</code>. Apply migration
						<code>0022</code>; refresh the table with <code>bun run update:price-index</code>.
					</p>
				</div>
				<div class="callout-card">
					<h3>API keys</h3>
					<p>
						The owner manages access at <code>/admin/api-keys</code>: create a key with scopes and
						an expiry, see when it was last used, revoke it in one click, and read the call log. A
						key is shown once and stored hashed.
					</p>
				</div>
				<div class="callout-card">
					<h3>History and Recently deleted</h3>
					<p>
						Off by default. The owner turns it on at <code>/admin/trash</code> (site setting
						<code>revisions_enabled</code>, table from <code>0060_revisions.sql</code>). From then
						on every save of a product, CMS item or redirect delete keeps a snapshot, a deleted
						record can be put back from <code>/admin/trash</code> under its old id, and the content
						editor shows a History list with Put back at
						<code>/api/cms/[type]/[id]/revisions</code>. Restore needs the same permission as the
						edit (<code>shop</code>, <code>cms</code> or <code>pages</code>), re-sanitizes rich
						text, and keeps the publish locks. At most 100 versions are kept per record, and the
						daily
						<code>prune-audit</code> job drops anything older than 90 days.
					</p>
				</div>
				<div class="callout-card">
					<h3>Manual order for CMS items</h3>
					<p>
						Give a content type <code>defaultSort: 'sort_order'</code> and
						<code>defaultSortDirection: 'asc'</code> in its settings (migration
						<code>0062_content_items_sort_order.sql</code>) and its items are listed in a hand-set
						order, with drag handles in <code>/admin/cms/&lt;type&gt;</code> (the keyboard works
						too). The order is saved by <code>POST /api/cms/&lt;type&gt;/reorder</code> with
						<code>itemIds</code> in the new order; items you did not move keep their places, and new items
						go to the end. Other types are unchanged.
					</p>
				</div>
				<div class="callout-card">
					<h3>Root layout cache</h3>
					<p>
						The command-palette items, the AI-provider flag and the analytics id are shared by every
						visitor, so the root layout reads them once and keeps the copy for five minutes (<code
							>src/lib/server/layout-chrome.ts</code
						>). Admins always see fresh data, and an admin write to content, AI keys or the
						analytics connection drops the copy at once. The content-type sync runs once per isolate
						instead of on every page view.
					</p>
				</div>
				<div class="callout-card">
					<h3>Outbound calls have a deadline</h3>
					<p>
						Server code calls other services through <code>fetchWithTimeout</code>
						(<code>src/lib/server/outbound.ts</code>, 8 seconds by default), including the GitHub
						and Discord sign-in callbacks and the OpenAI calls. A slow upstream fails fast into the
						caller's error path instead of hanging the request. <code>check:queries</code> and a
						unit test fail on a bare <code>fetch(</code> in server code.
					</p>
				</div>
				<div class="callout-card">
					<h3>Lighthouse from GitHub Actions</h3>
					<p>
						<code>.github/workflows/lighthouse.yml</code> runs Lighthouse daily on the live pages
						and sends the scores to <code>POST /api/lighthouse/report</code>, shown at
						<code>/admin/lighthouse</code> without Google's PageSpeed quota. Off until the
						repository has the variable <code>SITE_URL</code> and the secret
						<code>CRON_SECRET</code>. Run it by hand with
						<code>bun run lighthouse:report https://your.site</code>.
					</p>
				</div>
				<div class="callout-card">
					<h3>Public page edge cache</h3>
					<p>
						Off by default. Set <code>PUBLIC_PAGE_CACHE</code> (for example
						<code>home:60,content:120:600</code>) to let Cloudflare serve anonymous home, content,
						shop and page views from the edge. Signed-in requests get
						<code>private, no-store</code>, and responses that set cookies, error pages and routes
						with their own
						<code>Cache-Control</code> are never cached. See <code>docs/PUBLIC_PAGE_CACHE.md</code>.
					</p>
				</div>
				<div class="callout-card">
					<h3>Error page and sign-out</h3>
					<p>
						<code>src/error.html</code> is the page visitors see when the app cannot render at all
						(a failure before the layout runs). It is self-contained, follows light and dark, and
						never shows the raw error. Signing out returns you to the page you were on: public pages
						stay put, and pages that need a sign-in go to <code>/auth/login?next=</code> that page, so
						signing in again brings you back. The target is checked as a path on this site.
					</p>
				</div>
				<div class="callout-card">
					<h3>Staging</h3>
					<p>
						Optional and separate from production: copy <code>wrangler.staging.example.toml</code>
						to
						<code>wrangler.staging.toml</code> with staging's own Pages project, D1 database and KV
						namespace, then <code>bun run db:migrate:staging</code>,
						<code>bun run db:migrate:staging:list</code> to see what is pending,
						<code>bun run deploy:staging</code>
						and <code>bun run env:diff</code>. The scripts refuse to run if staging shares any id
						with production, deploy from a scratch directory so the live config is never read, and
						read every name and id from the two config files. See
						<code>docs/STAGING.md</code>.
					</p>
				</div>
				<div class="callout-card">
					<h3>Subscribers</h3>
					<p>
						The <code>NewsletterSignup</code> module posts to <code>/api/subscribe</code> when you
						give it <code>endpoint="/api/subscribe"</code>. Off by default: the owner turns it on at
						<code>/admin/subscribers</code> (site setting <code>subscribers_enabled</code>, table
						from <code>0061_subscribers.sql</code>). Signups are rate limited per address, a repeat
						gets the same answer as a new one, and a honeypot field catches bots. Each new address
						emails <code>CONTACT_NOTIFY_EMAIL</code> once. The admin list masks names and addresses,
						and <code>/api/subscribers?format=csv</code> is refused until the owner turns on PII
						reveal. Everyone can leave at <code>/unsubscribe/&lt;token&gt;</code>: opening the link
						asks, the button does it.
					</p>
				</div>
				<div class="callout-card">
					<h3>Redirects</h3>
					<p>
						Admins manage old-to-new addresses at <code>/admin/redirects</code> (migration
						<code>0024_redirects.sql</code>): pick 301, 302, 307 or 308 and see how many times each
						one was used. A redirect is looked up only when the site would otherwise answer "not
						found", so it never hides a live page and costs healthy pages nothing. The new address
						is a path on this site or an https address on an allowed host: the site's own, plus any
						you list in <code>REDIRECT_ALLOWED_HOSTS</code> (comma-separated). Loops and off-site targets
						are refused when you save, and again when a visitor is redirected.
					</p>
				</div>
				<div class="callout-card">
					<h3>Canonical host</h3>
					<p>
						The session cookie belongs to one host, so a visitor signed in on the bare domain would
						look signed out on <code>www</code>. The site sends <code>www.</code> + the host in
						<code>site.url</code> to that host (301 for reads, 308 for anything else), except
						webhook and cron paths. It never redirects on localhost, <code>*.pages.dev</code>,
						previews or tunnels. A request that reached the Worker over plain HTTP (Cloudflare's
						<code>cf-visitor</code> or <code>x-forwarded-proto</code>) is sent to the same address
						on https first, never on localhost. Every host that is not the one in
						<code>site.url</code>
						is served with <code>X-Robots-Tag: noindex</code>, so a preview never competes with
						production in search.
					</p>
				</div>
				<div class="callout-card">
					<h3>OAuth redirect address</h3>
					<p>
						The GitHub and Discord <code>redirect_uri</code> is built with
						<code>publicOrigin()</code>
						(<code>src/lib/utils/public-origin.ts</code>), not <code>url.origin</code>. Behind a
						tunnel or proxy the Worker can see plain http for a page the visitor loaded over https,
						and a
						<code>redirect_uri</code>
						that differs from the one registered with the provider is refused. An
						<code>x-forwarded-proto: https</code> header upgrades http to https; nothing ever downgrades.
					</p>
				</div>
				<div class="callout-card">
					<h3>Fetching a user-supplied URL</h3>
					<p>
						Never call a bare <code>fetch(url)</code> on an address a person wrote. Use
						<code>safeFetch</code> from <code>src/lib/server/ssrf.ts</code>: it refuses private,
						loopback, link-local and metadata addresses (including decimal, hex, octal and
						IPv4-mapped spellings), re-checks every redirect, and always has a timeout. Pass
						<code>resolve: dohResolve()</code> to also refuse a public name that points at a private
						address. See <code>docs/SSRF.md</code>.
					</p>
				</div>
				<div class="callout-card">
					<h3>Security contact</h3>
					<p>
						<code>/.well-known/security.txt</code> (RFC 9116) tells researchers where to send a
						vulnerability report. The template has no contact address of its own and invents none:
						set <code>SECURITY_CONTACT</code> to an email address or an https URL (comma-separated
						for several) and the file is served, with an <code>Expires</code> date recomputed on every
						request, 180 days ahead. Until then the path answers 404.
					</p>
				</div>
				<div class="callout-card">
					<h3>The site API</h3>
					<p>
						Everything is reachable under <code>/api/v1</code>, described at
						<code>/api/v1/openapi.json</code>. Send keys as <code>Authorization: Bearer nk_…</code>.
						Checkout (<code>POST /api/v1/checkout</code>) is public and prices every line from the
						catalog.
					</p>
				</div>
			</div>
			<p>
				Shop settings are environment variables, never request fields:
				<code>COMMERCE_TAX_RATE_PERCENT</code>, <code>COMMERCE_PRICES_INCLUDE_TAX</code>,
				<code>COMMERCE_FLAT_SHIPPING_CENTS</code>, <code>STRIPE_SECRET_KEY</code>,
				<code>STRIPE_PUBLISHABLE_KEY</code> and <code>STRIPE_WEBHOOK_SECRET</code> (webhook URL
				<code>/api/v1/webhooks/stripe</code>), plus optional <code>CHECKOUT_MODE</code>
				(<code>onpage</code>, the default, or <code>hosted</code>) and
				<code>STRIPE_WEBHOOK_SECRET_PREVIOUS</code> while rolling the signing secret. Without a
				Stripe key, orders wait for a manual payment; without the publishable key, the cart sends
				shoppers to Stripe's hosted page. See <code>docs/CHECKOUT.md</code> for test cards and
				<code>stripe listen</code>. <code>ORCHESTRATOR_KEY_SHA256</code>
				connects the Ammoura control room. Apply migrations <code>0016</code>–<code>0018</code> with
				<code>bun run db:migrate:local</code>; on-page checkout also needs <code>0034</code>–<code
					>0036</code
				>.
			</p>
			<h3 id="orders-payments-email">Payments, status and email</h3>
			<p>
				The Stripe webhook answers <code>503</code> until <code>STRIPE_WEBHOOK_SECRET</code> is set,
				so Stripe keeps retrying. It handles <code>checkout.session.completed</code> and
				<code>checkout.session.async_payment_succeeded</code> (the order becomes paid),
				<code>checkout.session.async_payment_failed</code> and
				<code>checkout.session.expired</code> (a pending order is cancelled), and for the on-page
				card form <code>payment_intent.succeeded</code>, <code>payment_intent.canceled</code>,
				<code>payment_intent.payment_failed</code> and <code>charge.refunded</code> (the last two
				are recorded on the order's payment history at <code>/admin/orders</code> and never change
				its status). Only this signed webhook marks an order paid, never the shopper's return to the
				cart. A payment that is smaller than the order total, or in another currency, leaves the
				order pending for a person to check. Each event is applied once per event id; a paid order
				never goes back to unpaid. <code>POST /api/v1/checkout/cancel</code> lets a shopper back out of
				an unpaid order: Stripe closes the payment first, then the order is cancelled.
			</p>
			<p>
				After paying, the shopper returns to <code>/cart?order=…</code>, which asks
				<code>GET /api/v1/orders/[id]/status</code> every 1.5 seconds for 20 seconds. That public endpoint
				returns the status word only, never an email, address or total, and the page says plainly when
				payment is still being confirmed.
			</p>
			<p>
				Email is optional. Set <code>RESEND_API_KEY</code> and <code>EMAIL_FROM</code> (and
				<code>EMAIL_REPLY_TO</code> if you want one), then apply migration <code>0020</code>. A
				receipt is sent when an order becomes paid and a shipping notice when it is marked shipped,
				each at most once per order: the <code>email_log</code> table refuses a second send. Without
				a key nothing is sent and the log records what was skipped. Email colours come from
				<code>emailTheme</code> in <code>src/lib/site.config.ts</code>.
			</p>
		</section>

		<section id="google-listings" class="docs-section">
			<h2>Google Listings</h2>
			<p>
				A shop is eligible for free listings and Shopping ads in Google Merchant Center without
				hand-made spreadsheets. Apply migration <code>0037</code> with
				<code>bun run db:migrate:local</code>. Each product has an optional
				<strong>Google listing</strong> section in <a href="/admin/products">/admin/products</a>
				(brand, GTIN, MPN, condition, category, sale price and window, extra images, color, size, material,
				gender, age group, item group, weight and size, custom labels). The rules live in one pure module,
				<code>packages/commerce/src/google-listing.ts</code>.
			</p>
			<h3 id="google-feed">The feed</h3>
			<p>
				<code>/feeds/google-products.xml</code> (RSS 2.0 with the <code>g:</code> namespace) and
				<code>/feeds/google-products.tsv</code> list active products. Auctions, products marked
				"keep out of the Google feed", and products with an error are left out, so one bad product
				cannot cost the account its standing. Prices are the catalog price in the product's own
				currency, for example <code>12.99 USD</code>; regional pricing is never applied to what
				Google sees. Paste the XML address into Merchant Center as a scheduled fetch. The feed is
				read from the Cloudflare cache for 15 minutes and pages through D1, so a 2000 product
				catalog costs one pass of reads, not one per visit.
			</p>
			<h3 id="google-health">Feed health</h3>
			<p>
				<a href="/admin/products/google">/admin/products/google</a> shows the feed address, when it was
				last fetched, how many products are valid, left out or carry warnings, and the first problems
				with a link to fix each. It also holds the ship-to countries, delivery times, return policy and
				default brand that the feed and each product page's structured data use. A section left blank
				is not claimed anywhere.
			</p>
			<h3 id="google-markup">Product page markup</h3>
			<p>
				Every <code>/shop/[slug]</code> page emits one JSON-LD <code>Product</code> with an
				<code>Offer</code> (price, currency, availability, condition, seller, shipping details and return
				policy when set), inside the page's single Organization and WebSite graph. The price in the markup
				is the price on the page, the price in the cart and the price in the feed. A sale price is charged
				at checkout while its window is open.
			</p>
			<h3 id="google-sync">Merchant API sync (optional, off)</h3>
			<p>
				Turn on <strong>Merchant API sync</strong> in <code>/admin/products/google</code> (owner
				only) to send changes every ten minutes through the
				<code>google-merchant-sync</code> scheduled job (<code>/api/cron/google-merchant-sync</code
				>). The service-account key is stored encrypted in KV, never in D1. Setup, disapproval
				reasons and what could not be verified:
				<code>docs/GOOGLE_LISTINGS.md</code>.
			</p>
		</section>

		<section id="auctions" class="docs-section">
			<h2>Auctions</h2>
			<p>
				Sell one unit of a product to the highest bidder. Create an auction from a product in
				<code>/admin/auctions</code> (the <code>shop</code> permission). Shoppers bid at
				<code>/auctions</code> and <code>/auctions/[slug]</code>. A won auction becomes an ordinary
				order, so payment, fulfilment and the orders API work as they do for any other sale.
			</p>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>Setup options</h3>
					<ul>
						<li>Starting price, and an optional hidden reserve.</li>
						<li>Buy it now, offered until the first bid (or until the reserve is met).</li>
						<li>Bid increment, or the tiered default.</li>
						<li>Extend by N seconds, so nobody wins with a last-moment bid.</li>
						<li>Winner must pay within N hours. Use 0 for manual payment.</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Proxy bidding</h3>
					<ul>
						<li>A bidder enters the most they will pay.</li>
						<li>The board shows only the price needed to stay in front.</li>
						<li>An equal maximum loses: the earlier bid wins a tie.</li>
						<li>The winner pays the price on the board, never their maximum.</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Closing and paying</h3>
					<ul>
						<li>
							The <code>settle-auctions</code> job runs every 5 minutes. It closes ended auctions and
							creates one pending order per winner.
						</li>
						<li>
							The winner pays on the auction page. Without Stripe keys the order waits for manual
							payment.
						</li>
						<li>Unpaid winners get one reminder, then the sale lapses and can be relisted.</li>
					</ul>
				</div>
			</div>
			<p>
				Bidders must be signed in and see an alias such as “Bidder 7F3A”, never a name or a maximum.
				Emails (won, outbid, pay soon, win cancelled) send once per event when
				<code>RESEND_API_KEY</code> and <code>EMAIL_FROM</code> are set. The full rules, tables and
				job behaviour are in <code>docs/AUCTIONS.md</code>.
			</p>
		</section>

		<section id="ai-workflow" class="docs-section">
			<h2>Working With AI in This Repo</h2>
			<p>
				Treat AI as a fast pair programmer, not as a source of truth. It is useful here because the
				repo already includes app structure, tests, and strong conventions, which gives the
				assistant real context to work against.
			</p>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>Good Prompts</h3>
					<ul>
						<li>Point the assistant at a concrete file, route, failing test, or command.</li>
						<li>Ask it to write or update tests first when changing behavior.</li>
						<li>
							Ask for narrow fixes instead of broad rewrites unless you want architectural change.
						</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Good Validation Habits</h3>
					<ul>
						<li>
							Have the assistant explain which route, store, or service controls the behavior.
						</li>
						<li>Require executable validation after changes, not only a diff summary.</li>
						<li>Always finish by running check, tests, and coverage.</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>What AI Is Best At Here</h3>
					<ul>
						<li>
							Tracing a route from UI to service layer and identifying the smallest edit surface.
						</li>
						<li>Adding tests around setup, auth, chat, or command palette behavior.</li>
						<li>
							Summarizing repo conventions such as Cloudflare bindings, migrations, and theme rules.
						</li>
					</ul>
				</div>
			</div>
			<p>
				If you are using an AI coding agent, keep requests concrete: mention the page or failing
				test, state the desired behavior, and ask for the smallest validating change that solves it.
			</p>
		</section>

		<section id="client-helpers" class="docs-section">
			<h2>Client Helpers and Offline</h2>
			<p>
				Small tested helpers for browser state, in <code>src/lib/utils/</code>. None changes a page
				until the page uses it. Details are in <code>docs/CLIENT_HELPERS.md</code>.
			</p>
			<ul>
				<li>
					<code>persisted.ts</code>: a versioned localStorage store with debounced save, flush on
					page hide, per-field validation, migrations, and a safe fallback for a corrupt store.
				</li>
				<li><code>history.ts</code>: undo and redo with batched checkpoints.</li>
				<li>
					<code>form-guard.ts</code> and <code>form-draft.ts</code>: one submit at a time, a plain
					failure notice that keeps what was typed, a dialog before a destructive action, and draft
					autosave. Used on <code>/admin/redirects</code> and <code>/admin/settings/pricing</code>.
				</li>
				<li>
					<code>url-state.ts</code>: the address as the one source of truth for filters and page, so
					Back works. Used on <code>/admin/orders</code>.
				</li>
				<li>
					<code>polling.ts</code>: polling that pauses in a hidden tab, backs off on errors, and
					keeps stale data while failing.
				</li>
				<li>
					<code>image-prep.ts</code>: strips GPS and camera data from photos before upload (the CMS
					image field has a checkbox, on by default), makes thumbnails, and lists the file types
					that open inline.
				</li>
			</ul>
			<h3 id="new-versions">New versions</h3>
			<p>
				After a deploy, open pages move to the new build by themselves: on the next page change, or
				on return after 30 seconds away. A page with unsaved work, an upload, an open dialog or
				playing media is never reloaded; it shows an "Update now" notice instead. Declare state no
				element shows with <code>holdUpdate</code> from <code>src/lib/updates/guards.ts</code>. See
				<code>docs/UPDATES.md</code>.
			</p>
			<p>
				Files in <code>static/</code> are named with <code>asset()</code> from
				<code>src/lib/asset.ts</code>, which adds a content hash (<code>?v=</code>), so a changed
				icon or image is fetched at once. HTML is revalidated on each use. See
				<code>docs/CACHING.md</code>.
			</p>
			<h3 id="offline-mode">Offline mode (off by default)</h3>
			<p>
				Set <code>offline: true</code> in <code>src/lib/site.config.ts</code> to register the
				service worker in <code>src/service-worker.ts</code>. It precaches the build, serves pages
				network first, and shows <code>/offline.html</code> when there is no network. It never
				caches
				<code>/admin</code>, <code>/api</code>, <code>/auth</code>, <code>/setup</code>,
				<code>/cart</code>, or private responses. Setting the flag back to false removes the worker
				and its caches on the next visit. See <code>docs/OFFLINE.md</code>.
			</p>
		</section>

		<div class="docs-group" id="group-operate">
			<p class="docs-group-label"><span aria-hidden="true">03</span> Run your site</p>
			<p class="docs-group-blurb">Sign-in, roles, and everything an admin watches.</p>
		</div>

		<section id="auth-and-setup" class="docs-section">
			<h2>Authentication and Setup Flow</h2>
			<p>
				Authentication is built into this app on a setup-first workflow — no third-party auth
				library sits in the request path. The browser receives an unsigned opaque session token
				(random, worthless without its server-side record — its SHA-256 digest is the lookup key),
				while the revocable session record, identity, and roles are loaded from D1 on every request.
				Authentication fails closed if D1 or <code>SESSION_SECRET</code> is unavailable.
			</p>
			<p>
				You can sign in with email and password, or with GitHub, Discord and Google once those
				providers are configured (Google is opt-in: add its client id and secret on the Auth Keys
				admin; see
				<code>docs/GOOGLE_AUTH.md</code>). The main routes are <code>/setup</code>,
				<code>/auth/login</code>,
				<code>/auth/signup</code>, and <code>/reset</code>. Password sign-in counts failures per
				address and per email (KV). Sign-up is limited to 5 accounts in ten minutes and 20 a day per
				address, counted in D1 before the password is hashed, so a script cannot spend your CPU for
				free.
			</p>
			<p>
				Changing a password asks for the current one and signs out your other sessions. Adding a way
				to sign in (a first password, a connected provider, or another account merged in) needs a
				sign-in within the last 15 minutes.
			</p>
			<p>
				A password sign-up does not prove the email address. When GitHub, Discord or Google later
				confirms that address and finds an account that was never confirmed, everything that could
				get into the account before is removed: the password, other connected providers, extra login
				emails, open sessions (also sessions it opened as another user) and API keys it created. The
				person can set a new password in their profile. An extra login email is never enough to join
				an account. One effect on very old accounts: a GitHub account with no stored link, confirmed
				first through Discord, is not found by GitHub again when the GitHub email is private.
				Connect GitHub from the profile page to bring the two together.
			</p>
			<p>
				The owner uses AI chat and voice without limit. Because sign-up is open by default, every
				other account is limited: 20 chat messages in ten minutes and 100 a day, and 300 a day for
				all of them together; 3 voice sessions in ten minutes and 10 a day, and 30 a day together. A
				request keeps only the newest 48,000 characters of a conversation. Change the numbers in
				<code>src/lib/server/ai-spend.ts</code>. Voice length is not limited, so set a spending
				limit with your AI provider too.
			</p>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>1. Configure</h3>
					<p>
						Set <code>SESSION_SECRET</code> and <code>SETUP_SECRET</code>, then open
						<code>/setup</code>
						and submit the bootstrap secret, GitHub OAuth credentials, and admin GitHub username.
					</p>
				</div>
				<div class="callout-card">
					<h3>2. Lock Setup</h3>
					<p>
						After owner/config state exists, only the authenticated owner can change setup or manage
						authentication keys. GitHub, Discord and Google validate unexpired one-time state in D1,
						exchange the provider code, then atomically consume that state before changing accounts
						or sessions. Discord and Google do not bootstrap ownership; they inherit owner status
						only when linked or matched to the configured GitHub owner account.
					</p>
				</div>
				<div class="callout-card">
					<h3>3. Reset When Needed</h3>
					<p>
						<code>/reset</code> is owner-only. It clears setup-related KV keys, revokes every active D1
						session, and clears the browser cookie. The reset route can also be disabled.
					</p>
				</div>
			</div>
		</section>

		<section id="roles-permissions" class="docs-section">
			<h2>Roles and Permissions</h2>
			<p>
				Access is a ladder, <strong>owner &gt; superadmin &gt; admin &gt; user</strong>, plus a list
				of named areas each admin may open. One rule does the work: you can only act on someone
				strictly below you, and you can only hand out a role strictly below your own. An admin
				cannot promote, demote or delete a peer, a superadmin or the owner, and nobody can promote
				themselves.
			</p>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>The owner is configuration</h3>
					<p>
						The owner is set by <code>GITHUB_OWNER_ID</code> (or setup), never by the
						<code>users.role</code> column, so no request can assign or remove it. Superadmins hold
						every area, including <code>pii</code>, and cannot be limited.
					</p>
				</div>
				<div class="callout-card">
					<h3>Areas for admins</h3>
					<p>
						<code>cms</code>, <code>pages</code>, <code>users</code> (view the list),
						<code>users-manage</code> (change roles and delete, below their own role),
						<code>stats</code>, <code>pii</code>, <code>api-keys</code>, <code>contact</code>,
						<code>lighthouse</code> and <code>shop</code>. Settings, auth keys, AI keys, the
						analytics connection, setup and reset stay with the owner and superadmins. Only the
						owner or a superadmin can change an admin's areas.
					</p>
				</div>
				<div class="callout-card">
					<h3>Managing access</h3>
					<p>
						On <code>/admin/users</code> choose <strong>Manage access</strong> on a row to set the role
						and tick the areas. The sidebar only shows links the signed-in admin can use, but every load
						and API also checks the permission itself. Role and areas are re-read from the database on
						every request, so a change applies on the next click.
					</p>
				</div>
				<div class="callout-card">
					<h3>Upgrading</h3>
					<p>
						Migration <code>0021</code> adds <code>users.role</code> and
						<code>user_permissions</code>. Existing admins keep every area they could reach before
						(and <code>can_view_stats</code> becomes the <code>stats</code> permission); nobody is
						promoted and owner-only areas are not handed out. <code>is_admin</code> and
						<code>can_view_stats</code> stay in sync. To add an area, add it to
						<code>src/lib/access/permissions.ts</code>, guard its routes with
						<code>requirePermission</code>, and give its nav entry a <code>permission</code>.
					</p>
				</div>
			</div>
		</section>

		<section id="access-gate" class="docs-section">
			<h2>Sign-up and Sign-in Access</h2>
			<p>
				Both controls are open by default. On <code>/admin/settings</code> the owner can close
				account creation (<code>ALLOW_SIGNUPS</code>) and set a sign-in allowlist (<code
					>LOGIN_ALLOWLIST</code
				>, one email per line). The owner always passes both, and nobody is signed out. The gate
				runs in the sign-up and sign-in routes and in the GitHub and Discord callbacks. An
				environment variable of the same name pins the policy and makes the form read-only. The API
				is <code>/api/admin/settings/access</code>. Details:
				<code>docs/ACCESS_GATE.md</code>.
			</p>
		</section>

		<section id="early-access" class="docs-section">
			<h2>Early-access Waitlist</h2>
			<p>
				While coming-soon mode is on, the holding page carries an email form that posts to
				<code>/api/early-access</code>. It is idempotent, has a hidden honeypot field, is rate
				limited, and creates no session. The list is at <code>/admin/early-access</code> (the
				<code>contact</code> area). Addresses are masked; the CSV (<code
					>/api/early-access?format=csv</code
				>) is only served to someone who may reveal PII and has reveal switched on. Details:
				<code>docs/EARLY_ACCESS.md</code>.
			</p>
		</section>

		<section id="contact-messages" class="docs-section">
			<h2>Contact Messages</h2>
			<p>
				Set <code>CONTACT_NOTIFY_EMAIL</code> and every new contact message is emailed to that
				address (once only, through the email log; the visitor is in Reply-To). Without it nothing
				is sent. On <code>/admin/contact-form-submissions</code> an admin with the contact area can
				mark a message as spam: it is resolved, hidden from the inbox, listed under <em>Spam</em>,
				and can be restored. Both actions are in the audit log. Details:
				<code>docs/CONTACT_MESSAGES.md</code>.
			</p>
		</section>

		<section id="cms-content-loss" class="docs-section">
			<h2>CMS Content-loss Guard</h2>
			<p>
				The rich-text editor cannot model an inline SVG, a figure or a table; left alone it would
				flatten them into prose on save and report success. They are now kept verbatim as preserved
				blocks (edit them in the HTML view), and the update API refuses a save that lowers their
				count with a <code>409</code> that names what would be lost. The editor asks you to confirm;
				a confirmed save sends <code>allowContentLoss</code> and is audited. Details:
				<code>docs/CMS_CONTENT_LOSS.md</code>.
			</p>
		</section>

		<section id="impersonation" class="docs-section">
			<h2>Signing in as a User</h2>
			<p>
				On <code>/admin/users</code> an owner, a superadmin, or an admin with
				<em>Manage users</em> can sign in as someone strictly below their own role to see what they
				see. Never the owner, a peer, yourself, or from inside another impersonation. The real
				person is stored server-side in the session and their privileges are re-read from the
				database on every request: demote them and the impersonation ends on the next click. The
				borrowed session holds only the areas the actor also holds. A banner with a
				<strong>Stop impersonating</strong> button stays on screen; start, stop and refused attempts
				are written to the audit log under the real actor. Endpoints:
				<code>/api/admin/users/[id]/impersonate</code> and
				<code>/api/auth/impersonation/stop</code> (POST, JSON only). Details:
				<code>docs/IMPERSONATION.md</code>.
			</p>
		</section>

		<section id="origin-guard" class="docs-section">
			<h2>Cross-site Write Guard</h2>
			<p>
				A hook refuses any write (<code>POST</code>, <code>PUT</code>, <code>PATCH</code>,
				<code>DELETE</code>) that carries the session cookie but does not come from this site: the
				<code>Origin</code> header must match, else the <code>Referer</code>, else
				<code>Sec-Fetch-Site</code>, and <code>Origin: null</code> is refused. Webhooks and cron,
				requests with an <code>Authorization</code> header (site API keys) and requests with no
				session are exempt. It runs for every route, so a new endpoint cannot forget. SvelteKit's
				own check covers form posts only; this covers JSON too. Details:
				<code>docs/ORIGIN_GUARD.md</code>.
			</p>
		</section>

		<section id="secrets-at-rest" class="docs-section">
			<h2>Secrets at Rest</h2>
			<p>
				AI provider keys and OAuth client secrets saved from the admin screens are encrypted
				(AES-256-GCM, bound to their record) before they are written to KV, and the admin UI only
				shows that a key is configured plus its last four characters. Set the
				<code>ENCRYPTION_KEY</code> secret (<code>bun run generate:encryption-key</code>) so the key
				lives outside KV; without it the app generates one and keeps it in KV, which encrypts the
				values but does not defend against someone who can read the whole namespace. To rotate, move
				the old value to <code>ENCRYPTION_KEY_PREVIOUS</code>; values are re-encrypted when read.
				Plaintext keys saved by earlier versions are migrated on first read.
			</p>
		</section>

		<section id="admin-analytics" class="docs-section">
			<h2>Admin Analytics</h2>
			<p>
				<code>/admin</code> is the built-in analytics surface: traffic over a 1, 7, 30, or 90-day window,
				views by route, the most-read CMS items, referrers, countries, an audience breakdown, and user
				and content growth over time. It is first-party — there is no third-party script, no account,
				and no API key to provision.
			</p>
			<p>
				Everything collected is a daily aggregate counter in D1. There are
				<strong>no cookies, no identifiers, and no IP addresses</strong> anywhere in the feature. The
				User-Agent is read to classify the request and then discarded, so only coarse buckets (operating
				system, browser, device, language, viewport) are ever stored, and country comes from the Cloudflare
				edge rather than from an IP lookup. Because nothing per-visitor is retained, this needs no consent
				banner.
			</p>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>Turning It On</h3>
					<ol>
						<li>
							Apply migrations <code>0007</code> through <code>0009</code>, plus
							<code>0014</code> for the Top content table, with
							<code>db:migrate:local</code> (or <code>db:migrate</code> for remote).
						</li>
						<li>
							Collection starts on the next request. Traffic and audience panels fill in as visits
							arrive.
						</li>
						<li>
							Country stays <code>(unknown)</code> in local development — it is supplied by the Cloudflare
							edge.
						</li>
						<li>
							<strong>Top content</strong> appears once a published CMS item is read. It is the only counter
							whose row count grows with your catalogue rather than with a fixed list, so on a large catalogue
							watch it — the retention cron is what keeps it in hand.
						</li>
					</ol>
				</div>
				<div class="callout-card">
					<h3>Granting Access</h3>
					<p>
						The owner always sees the dashboard stats. Any other admin needs the <code
							>can_view_stats</code
						>
						flag, which defaults to off so existing admins do not gain access on upgrade. Without it,
						an admin still lands on <code>/admin</code> but sees no stats:
					</p>
					<CodeBlock
						language="sql"
						code={`UPDATE users SET can_view_stats = 1 WHERE email = 'someone@example.com';`}
					/>
					<p>
						The permission is re-read from the database on every request, so revoking it takes
						effect without waiting for a sign-out.
					</p>
				</div>
				<div class="callout-card">
					<h3>Retention</h3>
					<p>
						The counter tables grow one row per day per dimension unless pruned. Set
						<code>CRON_SECRET</code> and have any scheduler POST to the retention endpoint; rows older
						than 400 days are removed.
					</p>
					<CodeBlock
						language="sh"
						code={`curl -X POST https://your-app/api/cron/prune-view-stats \\
  -H "Authorization: Bearer $CRON_SECRET"`}
					/>
				</div>
				<div class="callout-card">
					<h3>Platform Usage Meter</h3>
					<p>
						The same page tracks <em>billable</em> Function invocations — a larger set than page
						views, since bots, <code>/api/*</code> calls, 404s, and non-GET requests all count against
						your plan. It projects whether today will exhaust the free 100,000-request daily allowance
						before the UTC reset.
					</p>
					<p>
						Treat it as an early warning and a floor, not a bill: the Cloudflare dashboard remains
						authoritative.
					</p>
				</div>
				<div class="callout-card">
					<h3>Reading Stats From a Dashboard</h3>
					<p>
						An external dashboard can read the same numbers as JSON. The owner issues a
						<strong>stats token</strong> under "Dashboard access" on
						<code>/admin/analytics</code>; it is shown once, and only its hash is stored. The
						dashboard then sends it as a bearer token:
					</p>
					<CodeBlock
						language="sh"
						code={`curl https://your-app/api/stats/summary?window=7 \\
  -H "Authorization: Bearer nks_…"`}
					/>
					<p>
						The response is read-only and aggregate-only — exactly what <code>/admin</code> shows. Rotate
						replaces the token; Revoke cuts the dashboard off on its next read. A site that has never
						issued one answers 401 to every request.
					</p>
					<p>
						<strong>Add to StarSpace Dashboard</strong> does the issuing and the hand-off in one click:
						it sends this tab to the dashboard with the site, token, and name in the URL fragment (never
						the query string, so no server log or Referer sees it). It replaces the current token, and
						the dashboard asks you to confirm before it connects.
					</p>
				</div>
				<div class="callout-card">
					<h3>Connecting Google Analytics</h3>
					<p>
						Optional, and off until you turn it on. The owner opens
						<code>/admin/analytics</code>, pastes either the GA4 Measurement ID (<code
							>G-ABCD123456</code
						>) or the whole <code>gtag.js</code> snippet — the ID is read out of it — and saves. A toggle
						pauses the tag without discarding the ID, and Disconnect removes it entirely.
					</p>
					<p>
						The tag loads on public pages only. <code>/admin</code>, <code>/api</code>, and
						<code>/setup</code> are excluded, so your own admin traffic stays out of the numbers, and
						page views are sent on every client-side navigation rather than by gtag's automatic tracking,
						which would count only the first page of a visit.
					</p>
					<p>
						This is additive: the built-in stats keep working, and reports are read in Google's own
						console. Google Analytics sets cookies and collects per-visitor data, which is a
						different privacy posture from the built-in counters — review your privacy policy and
						add a consent banner where your jurisdiction requires one. Only the owner can change the
						connection.
					</p>
				</div>
			</div>
		</section>

		<section id="admin-time-zone" class="docs-section">
			<h2>Admin Time Zone</h2>
			<p>
				Every date and time in the admin area, and the days and hours on the Dashboard charts, are
				shown in one zone. By default (<code>auto</code>) that is the browser's own zone, read with
				<code>Intl.DateTimeFormat().resolvedOptions().timeZone</code> without asking, and handed to
				the server in a <code>tz</code> cookie so server rendering matches. Each user can set their
				own zone on their <a href="/profile#time-zone">profile</a>, which wins over everything else.
				The owner can pin a fixed IANA zone in <a href="/admin/settings">/admin/settings</a>; that
				beats the browser. With neither, the zone is UTC. The zone is named in the sidebar and on
				the Dashboard header.
			</p>
			<p>
				Counters are stored per UTC hour and per UTC day, so the Dashboard re-buckets what it can
				and says so: the 24-hour chart keeps UTC hours labelled in your zone, longer windows are
				rebuilt from the hourly totals into days of your zone, and the breakdown tables and the
				platform usage meter stay on UTC days. Apply migration <code>0032</code> and
				<code>0033</code>
				with
				<code>bun run db:migrate:local</code>. Public pages are not affected. Details:
				<code>docs/ADMIN_TIMEZONE.md</code>.
			</p>
		</section>

		<section id="audit-log" class="docs-section">
			<h2>Audit Log</h2>
			<p>
				<a href="/admin/audit">/admin/audit</a> (owners and superadmins) lists who changed what:
				user role changes, deletes and merges, content publish and delete, settings and key changes,
				API key create and revoke, builder page save, delete and restore, and shop product and order
				changes through
				<code>/api/v1</code>. It records changes only, never page views, and never a secret value: a
				key or setting change notes that it changed, and any detail field named like a token,
				secret, password or key is redacted. Filter by actor and action, search, and open a row for
				its detail.
			</p>
			<p>
				Rows are kept 365 days. The scheduled-jobs Worker fires <code>/api/cron/prune-audit</code>
				daily (or POST to it with <code>Authorization: Bearer $CRON_SECRET</code> from any
				scheduler) to delete older ones. Apply migration
				<code>0025</code> (shared with sign-in tracking) with <code>bun run db:migrate:local</code>.
				Details:
				<code>docs/AUDIT_LOG.md</code>.
			</p>
		</section>

		<section id="sign-in-tracking" class="docs-section">
			<h2>Sign-in Tracking</h2>
			<p>
				The owner can see who is signed in and where each sign-in came from at
				<a href="/admin/sign-ins">/admin/sign-ins</a>, and sign any session out. Recording is
				<strong>off by default</strong>, because it is the one place the site stores an IP address;
				the rest of the template stays cookie-free and IP-free. The owner switches it on on that
				page, under a plain-language disclosure.
			</p>
			<p>
				While on, each sign-in attempt, failures included, stores the method, whether it worked, the
				IP address (shown masked unless the owner reveals personal data), a rough device label such
				as “Chrome on macOS” (never the raw browser string), the country, and when a live session
				was last used. Passwords and typed email addresses are never stored, visitors who are not
				signing in are never recorded, and attempts are deleted after 90 days. Recording can never
				block a sign-in. If you turn it on, say so in your privacy policy. Details:
				<code>docs/SIGN_IN_TRACKING.md</code>.
			</p>
		</section>

		<section id="lighthouse" class="docs-section">
			<h2>Lighthouse Monitoring</h2>
			<p>
				<code>/admin/lighthouse</code> shows Lighthouse scores for your own public pages, worst
				first, with the specific audits that failed underneath each one. Press
				<strong>Run now</strong> to audit on demand.
			</p>
			<h3>How it measures without a browser</h3>
			<p>
				Lighthouse drives a real Chrome. A Cloudflare Worker has no browser, and this project
				deploys to Pages, which has no Cron Triggers either. So the scores come from Google's
				PageSpeed Insights API, which runs Lighthouse on Google's infrastructure and returns the
				report over HTTP — the audit is a <code>fetch</code>.
			</p>
			<p>
				The catch is that PSI can only reach a <strong>public URL</strong>. It cannot audit
				localhost or anything before your first deploy, so <code>site.url</code> has to be real. Until
				it is, the admin page says so rather than showing an empty table.
			</p>
			<h3>Scheduling it</h3>
			<p>
				There is no cron in a Pages deployment, so the template ships a small Worker,
				<code>cron-worker/</code>, that calls the endpoint daily (see
				<a href="#scheduled-jobs">Scheduled Jobs</a>). Any scheduler that can POST works too, with
				the same shared secret as the other background jobs:
			</p>
			<CodeBlock
				language="sh"
				code={`curl -X POST https://your-app.example/api/cron/lighthouse \\
  -H "Authorization: Bearer $CRON_SECRET"`}
			/>
			<p>
				Daily is plenty — PSI's keyless rate limit will not tolerate much more, and these scores do
				not move hourly. <code>PAGESPEED_API_KEY</code> is optional and only raises that limit. Full
				notes in <code>docs/LIGHTHOUSE_MONITORING.md</code>.
			</p>
		</section>

		<section id="scheduled-jobs" class="docs-section">
			<h2>Scheduled Jobs</h2>
			<p>
				Cloudflare Pages cannot run Cron Triggers, so a standalone Worker in
				<code>cron-worker/</code> wakes on a schedule and POSTs to the app's
				<code>/api/cron/*</code> routes with <code>CRON_SECRET</code>, retrying three times with
				exponential backoff. The app claims each job once per scheduled minute, so a retry or
				overlapping delivery never runs it twice, and records every run.
			</p>
			<p>
				<code>/admin/scheduled-jobs</code> lists each job with its last run, status and next
				expected run, and has a <strong>Run now</strong> button for admins.
			</p>
			<CodeBlock
				language="sh"
				code={`cd cron-worker
# set TARGET_URL in wrangler.toml to your site's origin
bunx wrangler deploy
bunx wrangler secret put CRON_SECRET   # same value as on the Pages project`}
			/>
			<p>
				It needs migration <code>0023_scheduled_job_runs.sql</code>. Adding a job and the details
				are in <code>docs/SCHEDULED_JOBS.md</code>.
			</p>
		</section>

		<section id="agent-readiness" class="docs-section">
			<h2>Agent Readiness</h2>
			<p>
				This site publishes a machine-readable discovery layer so search crawlers and AI agents can
				find it, read it efficiently, and understand how to interact with it. Everything below is
				live without per-domain URL configuration. Placeholder Cloudflare bindings still make
				<code>/api/health</code> return <code>503</code> until project-owned D1/KV resources are configured.
			</p>
			<ul>
				<li>
					<a href="/robots.txt">/robots.txt</a> — crawl rules, explicit entries for AI crawlers (GPTBot,
					ClaudeBot, PerplexityBot and others), and Content Signals declaring how the content may be used.
				</li>
				<li>
					<a href="/sitemap.xml">/sitemap.xml</a> — every public page plus all published CMS content,
					regenerated on request, so newly published items appear when its short cache expires. Items
					scheduled for later are left out until their time.
				</li>
				<li>
					Landing pages at <a href="/who">/who</a>, <a href="/where">/where</a>,
					<a href="/what">/what</a>, <a href="/when">/when</a> and <a href="/why">/why</a> —
					hand-written SEO pages from <code>src/lib/landing/content/</code>. The shipped Example Co.
					pages are marked noindex and stay out of the sitemap until you replace them. Start a page
					with
					<code>bun run landing new &lt;family&gt; &lt;slug&gt;</code> and check them with
					<code>bun run landing report</code>; see <code>docs/SEO_LANDING_PAGES.md</code>.
				</li>
				<li>
					<a href="/.well-known/api-catalog">/.well-known/api-catalog</a> — an RFC 9727 catalog of this
					deployment's APIs.
				</li>
				<li>
					<a href="/.well-known/agent-skills/index.json">/.well-known/agent-skills/index.json</a>
					— short guides teaching an agent how to read content and contact the site, each with a SHA-256
					digest.
				</li>
				<li>
					<a href="/auth.md">/auth.md</a> — how agents authenticate (and what is not offered).
				</li>
				<li>
					<a href="/api/health">/api/health</a> — service health, used as the catalog's status link.
				</li>
			</ul>
			<p>
				The catalog currently anchors these implemented endpoints:
				<code>/api/contact-form-submissions</code>, <code>/api/health</code>,
				<code>/api/cms/types</code>, <code>/api/chat/models</code>, and
				<code>/api/chat/stream</code>. Their catalog notes distinguish public, Turnstile-gated, and
				session-authenticated access.
			</p>

			<h3>Reading pages as Markdown</h3>
			<p>
				Any page can be fetched as Markdown instead of HTML by sending an
				<code>Accept: text/markdown</code> header. Browsers are unaffected — HTML remains the
				default. Responses include an <code>x-markdown-tokens</code> estimate so an agent can budget context
				before reading.
			</p>
			<CodeBlock language="sh" code={`curl -H 'Accept: text/markdown' ${site.url}/`} />

			<h3>In-browser tools (WebMCP)</h3>
			<p>
				When opened by a WebMCP-capable agent, this site registers tools for searching content,
				listing pages, reading a page as Markdown, navigating, and switching theme. They are
				read-and-navigate only and restricted to this site's own origin. The page-reading tool
				enforces the public sitemap allowlist with browser credentials omitted, so an authenticated
				visitor cannot expose private/admin pages through WebMCP.
			</p>

			<h3>Content usage policy</h3>
			<p>
				The shipped default is fully permissive — <code>search=yes, ai-input=yes, ai-train=yes</code
				>
				— which matches NebulaKit's public open-source content. Change
				<code>CONTENT_SIGNAL</code> in <code>src/lib/agent-discovery.ts</code> before publishing any proprietary
				content; every robots.txt group picks the change up automatically.
			</p>
			<p>
				DNS-based discovery (DNS-AID) is the one piece that must be added by hand, since DNS records
				live with your provider rather than in this repo. See
				<code>docs/AGENT_READINESS.md</code> for the exact records and the DNSSEC requirement.
			</p>
		</section>

		<div class="docs-group" id="group-ship">
			<p class="docs-group-label"><span aria-hidden="true">04</span> Ship it</p>
			<p class="docs-group-blurb">
				Bindings, migrations, deployment, and what to do when it breaks.
			</p>
		</div>

		<section id="cloudflare-bindings" class="docs-section">
			<h2>Cloudflare Bindings</h2>
			<p>NebulaKit is configured for Cloudflare Pages with these bindings in wrangler.toml:</p>
			<ul>
				<li><code>DB</code> as D1 database binding (database name: nebulakit-db).</li>
				<li><code>KV</code> as KV namespace for runtime config and flags.</li>
				<li><code>BUCKET</code> as R2 bucket binding.</li>
				<li>Queue producer binding is documented but commented out by default.</li>
			</ul>
			<p>
				Set app secrets in Cloudflare dashboard or Wrangler secrets for production. Avoid committing
				raw secrets to source control.
			</p>
			<h3 id="database-identity">Database identity check</h3>
			<p>
				Set <code>DATABASE_APP_ID</code> to a stable id for the site and the first request claims
				the bound D1 for it; a database that belongs to another id is refused with a 503 (<code
					>/api/health</code
				>
				still answers). Unset, nothing is checked and one loud line is logged per isolate. See
				<code>docs/DATABASE_IDENTITY.md</code>.
			</p>
		</section>

		<section id="database-migrations" class="docs-section">
			<h2>Database Migrations</h2>
			<p>
				Migrations are ordered SQL files under <code>migrations/</code> and tracked by D1. Never edit
				or delete existing migration files once committed to main.
			</p>
			<CodeBlock
				language="sh"
				code={`# Apply pending migrations to local D1
bun run db:migrate:local

# Apply pending migrations to remote D1
bun run db:migrate

# List migration status
bun run db:migrate:list`}
			/>
			<p>
				When schema changes are needed, create a new file with the next sequence number (for
				example,
				<code>0012_add_feature_flag.sql</code>) and use ALTER TABLE or new CREATE statements.
			</p>
		</section>

		<section id="deployment" class="docs-section">
			<h2>Deployment to Cloudflare Pages</h2>
			<ol>
				<li>Push your repository to GitHub.</li>
				<li>
					In Cloudflare dashboard, open
					<a
						href="https://dash.cloudflare.com/?to=/:account/pages/new/provider/github"
						target="_blank"
						rel="noopener noreferrer">Pages</a
					>
					and connect the repository.
				</li>
				<li>Use build command <code>bun run build</code>.</li>
				<li>Use output directory <code>.svelte-kit/cloudflare</code>.</li>
				<li>Add D1, KV, and R2 bindings to the Pages project settings.</li>
				<li>Add required environment variables and secrets.</li>
				<li>Deploy and verify auth, setup flow, and database connectivity.</li>
			</ol>
			<p>
				The local deploy script already uses <code
					>wrangler pages deploy .svelte-kit/cloudflare</code
				>.
			</p>
		</section>

		<section id="troubleshooting" class="docs-section">
			<h2>Troubleshooting</h2>
			<ul>
				<li>
					If setup API reports KV unavailable, create KV namespaces and update wrangler.toml binding
					IDs.
				</li>
				<li>
					If login fails after setup, confirm OAuth callback URL and ensure GitHub credentials are
					valid.
				</li>
				<li>
					If migrations fail, run <code>bun run db:migrate:list</code> and check migration numbering.
				</li>
				<li>
					If command palette entries are missing, verify AI provider status and authentication
					state.
				</li>
			</ul>
		</section>

		<div class="docs-group" id="group-reference">
			<p class="docs-group-label"><span aria-hidden="true">05</span> Reference</p>
			<p class="docs-group-blurb">Commands, tests, layout, and links.</p>
		</div>

		<section id="commands" class="docs-section">
			<h2>Core Commands</h2>
			<p>These scripts are defined in package.json and are the canonical local workflow.</p>
			<div class="callout-grid">
				<div class="callout-card">
					<h3>Development</h3>
					<ul>
						<li><code>bun run dev</code> runs on host 0.0.0.0, port 4277.</li>
						<li><code>bun run preview</code> previews the production build on port 4277.</li>
						<li><code>bun run check</code> runs Svelte sync plus svelte-check.</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Testing</h3>
					<ul>
						<li><code>bun run test</code> runs Vitest in CI mode.</li>
						<li><code>bun run test:watch</code> runs Vitest in watch mode.</li>
						<li><code>bun run test:e2e</code> runs Playwright tests.</li>
						<li><code>bun run test:all</code> runs unit tests, then E2E tests.</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Deploy and Validation</h3>
					<ul>
						<li><code>bun run deploy</code> builds then deploys .svelte-kit/cloudflare.</li>
						<li><code>bun run validate:contrast</code> checks theme contrast.</li>
						<li>
							<code>bun run validate:spacing</code> fails when a padding, margin or gap uses a fixed
							length instead of a <code>--spacing-*</code> token; <code>bun run fix:spacing</code> snaps
							them.
						</li>
						<li><code>bun run validate:all</code> runs check + test + contrast validation.</li>
					</ul>
				</div>
				<div class="callout-card">
					<h3>Checks and Tooling</h3>
					<ul>
						<li>
							<code>bun run build:ci</code> checks bindings, then builds. Run it before you push.
						</li>
						<li>
							<code>bun run check:bindings</code>, <code>check:migrations</code> and
							<code>check:queries</code> catch binding, migration and SQL mistakes early.
						</li>
						<li><code>bun run check:watch</code> keeps svelte-check running.</li>
						<li>
							<code>bun run check:branding</code> scans the built output of a customized app for
							leftover template names, an empty prerender and a relative <code>og:image</code>. It
							does nothing while <code>site.slug</code> is still <code>nebulakit</code>.
						</li>
						<li>
							<code>bun run format:check</code> runs <code>prettier --check</code> over the
							repository (CI runs it). <code>bun run audit:deps</code> prints a
							<code>bun audit</code>
							report and exits 0 unless <code>NEBULAKIT_AUDIT_STRICT=true</code>. Dependabot opens
							weekly grouped updates for bun and GitHub Actions.
						</li>
						<li>
							<code>bun run check:pages-size</code> fails when a built file is over 25 MiB, the most Cloudflare
							Pages accepts for one file. Run it after a build.
						</li>
						<li><code>bun run build:dafny</code> compiles the Dafny proof cores to JavaScript.</li>
						<li><code>bun run setup:cf</code> creates the Cloudflare resources for you.</li>
						<li><code>bun run dev:tunnel</code> starts the dev server behind a public tunnel.</li>
						<li><code>bun run og:generate</code> rebuilds the social-share image.</li>
						<li><code>bun run seo:external</code> runs the external SEO checks.</li>
						<li>
							<code>bun run test:ui</code>, <code>test:e2e:ui</code> and
							<code>test:e2e:headed</code>
							open the test runners with a window.
						</li>
						<li>
							<code>bun run palette:scan</code> and <code>test:contrast-exhaustive</code> audit colour
							use and contrast.
						</li>
					</ul>
				</div>
			</div>
		</section>

		<section id="testing" class="docs-section">
			<h2>Testing and Quality Gates</h2>
			<p>
				NebulaKit follows Test-Driven Development. Write failing tests first, then implementation,
				then refactor.
			</p>
			<CodeBlock
				language="sh"
				code={`# Run all tests
bun run test

# Run tests in watch mode
bun run test:watch

# Check coverage
bun run test:coverage

# Run E2E tests
bun run test:e2e

# Run all tests (unit + E2E)
bun run test:all

# Accessibility: axe over every page in a browser, and the browserless unit layer
bun run test:a11y
bun run test:a11y:unit`}
			/>
			<p>
				The accessibility gate targets WCAG 2.2 Level AA. <code>bun run test:a11y</code> runs
				axe-core over every route in light and dark themes at 1280 and 375 px wide, plus open
				dialogs, menus, toasts and form errors, and checks focus, target size, reflow, and text
				spacing. A new page is covered automatically; one that cannot be visited needs a reason in
				<code>tests/a11y/routes.ts</code>. Automated checks find only part of WCAG, so the gate
				comes with a written manual checklist (keyboard, screen reader, zoom, forced colours,
				reduced motion). See
				<code>docs/ACCESSIBILITY.md</code>. The public <code>/accessibility</code> page states the target
				and tells visitors how to report a barrier.
			</p>
			<p>
				Vitest enforces a 95% floor for lines, statements, functions, and branches. A change is not
				ready when any metric falls below that threshold.
			</p>
		</section>

		<section id="project-structure" class="docs-section">
			<h2>Project Structure</h2>
			<CodeBlock
				language="text"
				code={`NebulaKit/
├── .github/              # Copilot and workflow instructions
├── src/
│   ├── lib/
│   │   ├── components/     # Reusable UI components
│   │   ├── services/       # Business logic
│   │   ├── stores/         # Svelte stores
│   │   ├── types/          # Shared type definitions
│   │   └── utils/          # Helpers
│   ├── routes/             # SvelteKit routes
│   │   ├── api/            # API endpoints
│   │   ├── auth/           # Authentication pages
│   │   ├── admin/          # Owner and admin screens
│   │   ├── auctions/       # Public auctions
│   │   ├── chat/           # Chat UI
│   │   ├── shop/ cart/     # Storefront and checkout
│   │   ├── status/         # Public status page
│   │   ├── feeds/          # Google Merchant product feeds
│   │   ├── media/          # Serves uploaded files from R2
│   │   ├── privacy/ terms/ # Legal pages: edit before launch
│   │   ├── setup/          # First-time setup flow
│   │   └── documentation/  # This page
│   ├── app.css            # Global styles & theme
│   └── app.html           # HTML shell and install metadata
├── tests/                  # unit/integration/e2e tests
├── migrations/             # Immutable D1 migration files
├── docs/                   # Extended project docs
└── wrangler.toml           # Cloudflare bindings/config`}
			/>
			<p>
				<code>/media/&lt;key&gt;</code> streams uploaded files from the R2 bucket, with byte ranges
				so video plays on iOS, and answers a conditional request (weak, listed or <code>*</code>
				<code>If-None-Match</code>) with a 304 that repeats the cache header. <code>/privacy</code>
				and <code>/terms</code> ship as template text. Replace both with your own before you launch.
				Admin image uploads (<code>/api/admin/upload</code>) are typed by their leading bytes, not
				the declared MIME type: only real PNG, JPEG, GIF and WebP files are stored, and a file whose
				declared type disagrees with its bytes is refused. Anything else in the bucket is served as
				a download, never inline. Metadata inside an image (EXIF, GPS) is stored as uploaded, so
				strip it first if it must not be public.
			</p>
		</section>

		<section id="references" class="docs-section">
			<h2>References</h2>
			<ul>
				<li>
					<a
						href="https://github.com/starspacegroup/NebulaKit"
						target="_blank"
						rel="noopener noreferrer">GitHub repository</a
					>
				</li>
				<li>
					<a
						href="https://github.com/starspacegroup/NebulaKit/blob/main/README.md"
						target="_blank"
						rel="noopener noreferrer">README</a
					>
				</li>
				<li>
					<a
						href="https://github.com/starspacegroup/NebulaKit/blob/main/CONTRIBUTING.md"
						target="_blank"
						rel="noopener noreferrer">Contributing Guide</a
					>
				</li>
				<li>
					<a
						href="https://github.com/starspacegroup/NebulaKit/blob/main/docs/CLOUDFLARE_SETUP.md"
						target="_blank"
						rel="noopener noreferrer">Cloudflare Setup</a
					>
				</li>
				<li>
					<a
						href="https://github.com/starspacegroup/NebulaKit/blob/main/docs/THEME_SYSTEM.md"
						target="_blank"
						rel="noopener noreferrer">Theme System</a
					>
				</li>
				<li>
					<a
						href="https://developers.cloudflare.com/pages/framework-guides/deploy-a-svelte-kit-site/"
						target="_blank"
						rel="noopener noreferrer">Cloudflare Pages plus SvelteKit Guide</a
					>
				</li>
			</ul>
		</section>

		<section id="contributing" class="docs-section">
			<h2>Contributing</h2>
			<p>
				Use TDD, keep changes small and reviewable, and run tests plus checks before opening a pull
				request.
			</p>
			<ul>
				<li>Write tests before implementation changes.</li>
				<li>Run bun run check, bun run test, and bun run test:coverage.</li>
				<li>Prefer Cloudflare-native services and minimal external dependencies.</li>
				<li>Do not edit past migration files; create a new one instead.</li>
			</ul>
		</section>

		<footer class="docs-footer">
			<p>
				If NebulaKit helps your workflow, consider giving the project a star on <a
					href="https://github.com/starspacegroup/NebulaKit"
					target="_blank"
					rel="noopener noreferrer">GitHub</a
				>!
			</p>
		</footer>
	</div>
</div>

<style>
	.docs-page {
		min-height: 100vh;
		padding: var(--spacing-xl) var(--spacing-md);
		background-color: var(--color-background);
	}

	.docs-container {
		max-width: var(--layout-page-max-width);
		margin: 0 auto;
	}

	.docs-header {
		text-align: center;
		margin-bottom: var(--spacing-2xl);
		padding-bottom: var(--spacing-xl);
		border-bottom: 1px solid var(--color-border);
	}

	.docs-header h1 {
		font-size: clamp(1.75rem, 9vw, 2.5rem);
		font-weight: 700;
		color: var(--color-text);
		margin-bottom: var(--spacing-md);
	}

	.docs-intro {
		font-size: 1.125rem;
		color: var(--color-text-secondary);
		max-width: 680px;
		margin: 0 auto;
	}

	/* Phone: one column, a sticky "On this page" bar that opens the nav.
	   Desktop (>=1024px): the container is a two-column grid; the sidebar is
	   sticky in column 1 and every section is a direct child in column 2. */
	.docs-container {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		column-gap: var(--spacing-2xl);
	}

	.docs-container > * {
		min-width: 0;
	}

	.docs-sidebar {
		position: sticky;
		top: 4rem; /* sits just under the sticky site header */
		z-index: 5;
		margin: 0 calc(var(--spacing-md) * -1) var(--spacing-lg);
		padding: var(--spacing-sm) var(--spacing-md);
		background-color: var(--color-background);
		border-bottom: 1px solid var(--color-border);
	}

	.docs-nav-toggle {
		display: flex;
		width: 100%;
		justify-content: space-between;
		gap: var(--spacing-md);
		padding: var(--spacing-sm) var(--spacing-md);
		background-color: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font: inherit;
		cursor: pointer;
	}

	.docs-nav-current {
		color: var(--color-primary);
		font-weight: 600;
	}

	.docs-nav {
		display: none;
		max-height: 70vh;
		overflow-y: auto;
		padding: var(--spacing-md) 0;
	}

	.docs-nav[data-open='true'] {
		display: block;
	}

	.docs-nav ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.docs-nav-group + .docs-nav-group {
		margin-top: var(--spacing-md);
	}

	.docs-nav-label {
		margin: 0 0 var(--spacing-xs);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-text-secondary);
	}

	.docs-nav-label span,
	.docs-group-label span {
		color: var(--color-primary);
		margin-right: var(--spacing-xs);
	}

	.docs-nav a {
		display: block;
		padding: var(--spacing-xs) var(--spacing-sm);
		color: var(--color-text-secondary);
		text-decoration: none;
		border-left: 2px solid transparent;
		border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
		font-size: 0.9rem;
		transition: all var(--transition-fast);
	}

	.docs-nav a:hover {
		color: var(--color-text);
		background-color: var(--color-surface-hover);
	}

	.docs-nav a.active {
		color: var(--color-primary);
		border-left-color: var(--color-primary);
		background-color: var(--color-surface);
		font-weight: 600;
	}

	.docs-tiles {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: var(--spacing-md);
		margin-bottom: var(--spacing-xl);
	}

	.docs-tile {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
		padding: var(--spacing-md);
		background-color: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		text-decoration: none;
		transition: all var(--transition-fast);
		/* A wide font must wrap "Troubleshooting", not push the page sideways. */
		overflow-wrap: anywhere;
	}

	.docs-tile span {
		font-size: 0.8rem;
		color: var(--color-text-secondary);
	}

	.docs-tile strong {
		color: var(--color-text);
	}

	.docs-tile:hover {
		border-color: var(--color-primary);
		transform: translateY(-1px);
	}

	.docs-group {
		margin: var(--spacing-xl) 0 var(--spacing-lg);
		padding: var(--spacing-md) var(--spacing-lg);
		background-color: var(--color-surface);
		border-left: 4px solid var(--color-primary);
		border-radius: var(--radius-md);
		scroll-margin-top: 9.5rem; /* clears the site header and the phone bar */
	}

	.docs-group-label {
		margin: 0;
		font-size: 0.8rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-text);
	}

	.docs-group-blurb {
		margin: var(--spacing-xs) 0 0;
		color: var(--color-text-secondary);
	}

	@media (min-width: 1024px) {
		.docs-section,
		.docs-group,
		.docs-section h3[id] {
			scroll-margin-top: 5rem;
		}

		.docs-container {
			grid-template-columns: 15rem minmax(0, 1fr);
			align-items: start;
		}

		.docs-header,
		.docs-footer {
			grid-column: 1 / -1;
		}

		.docs-sidebar {
			grid-column: 1;
			grid-row: 2 / span 200;
			top: 5rem;
			margin: 0;
			padding: 0;
			border-bottom: none;
			background: none;
			max-height: calc(100vh - 6rem);
			overflow-y: auto;
		}

		.docs-container > :not(.docs-header, .docs-sidebar, .docs-footer) {
			grid-column: 2;
		}

		.docs-nav-toggle {
			display: none;
		}

		.docs-nav {
			display: block;
			max-height: none;
			padding-top: 0;
		}
	}

	.docs-section {
		margin-bottom: var(--spacing-2xl);
		padding-bottom: var(--spacing-xl);
		border-bottom: 1px solid var(--color-border);
		scroll-margin-top: 9.5rem; /* clears the site header and the phone bar */
	}

	.docs-section:last-of-type {
		border-bottom: none;
	}

	.docs-section h2 {
		font-size: 1.75rem;
		font-weight: 600;
		color: var(--color-text);
		margin-bottom: var(--spacing-lg);
	}

	.docs-section h3 {
		font-size: 1.25rem;
		font-weight: 600;
		color: var(--color-text);
		margin-top: var(--spacing-xl);
		margin-bottom: var(--spacing-md);
	}

	.docs-section p {
		color: var(--color-text-secondary);
		line-height: 1.7;
		margin-bottom: var(--spacing-md);
	}

	.docs-section ul,
	.docs-section ol {
		color: var(--color-text-secondary);
		margin-left: var(--spacing-xl);
		margin-bottom: var(--spacing-md);
	}

	.docs-section li {
		margin-bottom: var(--spacing-sm);
		line-height: 1.6;
	}

	/* The shell fills the screen; body text does not. Only the section's own
	   paragraphs, lists and code blocks are capped — the child combinator leaves
	   text inside callout cards to fill its grid track. */
	.docs-section > p,
	.docs-section > ul,
	.docs-section > ol,
	.docs-section > :global(.code) {
		max-width: var(--layout-prose-max-width);
	}

	.docs-section :global(.code) {
		margin-bottom: var(--spacing-md);
	}

	.docs-section code {
		/* Long identifiers such as event names must wrap, not push the page sideways. */
		overflow-wrap: anywhere;
		font-family: var(--font-mono);
		font-size: 0.875rem;
		padding: var(--spacing-2xs) var(--spacing-sm);
		background-color: var(--color-surface);
		border-radius: var(--radius-sm);
		color: var(--color-text);
	}

	.docs-section pre {
		background-color: var(--color-surface);
		padding: var(--spacing-md);
		border-radius: var(--radius-md);
		overflow-x: auto;
		margin-bottom: var(--spacing-md);
	}

	.docs-section pre code {
		padding: 0;
		background: none;
	}

	.docs-section a {
		color: var(--color-primary);
		text-decoration: none;
	}

	/* Links inside prose carry an underline at rest — colour alone cannot mark a
	   link in a block of text (WCAG 1.4.1). Button-like links sit outside p/li
	   and keep their undecorated look. */
	.docs-section p a,
	.docs-section li a {
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}

	.docs-section a:hover {
		text-decoration: underline;
	}

	.callout-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
		gap: var(--spacing-lg);
		margin-top: var(--spacing-lg);
	}

	/* Past this width an auto-fit 1fr track stretches a two-card section into two
	   1200px cards. Cap the track and align the row with the text beside it. */
	@media (min-width: 1400px) {
		.callout-grid {
			grid-template-columns: repeat(auto-fit, minmax(250px, 480px));
			justify-content: start;
		}
	}

	.callout-card {
		padding: var(--spacing-lg);
		background-color: var(--color-surface);
		border-radius: var(--radius-lg);
		border: 1px solid var(--color-border);
	}

	.callout-card h3 {
		margin-top: 0;
		margin-bottom: var(--spacing-sm);
		font-size: 1.125rem;
	}

	.callout-card p,
	.callout-card ul {
		margin-bottom: 0;
		font-size: 0.9375rem;
		margin-left: 0;
	}

	.docs-footer {
		text-align: center;
		padding-top: var(--spacing-xl);
		color: var(--color-text-secondary);
	}

	.docs-footer a {
		color: var(--color-primary);
		text-decoration: none;
	}

	/* Prose link in the footer sentence — underlined at rest (WCAG 1.4.1). */
	.docs-footer p a {
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}

	.docs-footer a:hover {
		text-decoration: underline;
	}

	.quickstart-recommendation {
		text-align: center;
		font-size: 0.9375rem;
		margin-bottom: var(--spacing-md);
	}

	.quickstart-shell {
		max-width: 980px;
		/* Left-aligned rather than centred: on a wide shell the terminal belongs
		   under its heading, not floating mid-page. Below 980px it fills anyway. */
		margin: 0 auto 0 0;
		padding: var(--spacing-md);
		border-radius: var(--radius-lg);
		border: 1px solid var(--color-border);
		background: linear-gradient(145deg, var(--color-surface) 0%, var(--color-background) 85%);
		box-shadow: var(--shadow-md);
	}

	.quickstart-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--spacing-sm);
		margin-bottom: var(--spacing-md);
	}

	.quickstart-tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--spacing-xs);
	}

	.quickstart-tag {
		display: inline-flex;
		align-items: center;
		padding: var(--spacing-xs) var(--spacing-sm);
		font-size: 0.8rem;
		font-weight: 600;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background-color: var(--color-background);
		color: var(--color-text-secondary);
	}

	.quickstart-tag--recommended {
		background-color: var(--color-primary-solid);
		border-color: var(--color-primary);
		color: var(--color-on-solid);
	}

	.quickstart-window {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		background-color: var(--color-background);
	}

	.quickstart-window-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: var(--spacing-sm) var(--spacing-smd);
		border-bottom: 1px solid var(--color-border);
		background-color: var(--color-surface);
	}

	.window-controls {
		display: flex;
		gap: var(--spacing-xs);
	}

	.window-dot {
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 999px;
		background-color: var(--color-border);
	}

	.quickstart-window-title {
		margin: 0;
		color: var(--color-text-secondary);
		font-size: 0.8rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.quickstart-code {
		margin: 0;
		padding: var(--spacing-lg);
		background-color: var(--color-background);
		border-radius: 0;
	}

	.quickstart-code code {
		display: block;
		font-size: 0.95rem;
		line-height: 1.7;
		white-space: normal;
	}

	.quickstart-line {
		display: block;
		white-space: normal;
	}

	.quickstart-line--blank {
		height: 1.1rem;
	}

	.quickstart-line--comment {
		margin-top: var(--spacing-2xs);
	}

	.quickstart-line--command {
		display: flex;
		align-items: baseline;
		gap: var(--spacing-sm);
	}

	.token-comment {
		color: var(--color-text-secondary);
	}

	.token-prompt {
		color: var(--color-success);
		margin-right: var(--spacing-sm);
	}

	.token-bin {
		color: var(--color-primary);
		font-weight: 700;
	}

	.token-args {
		color: var(--color-text);
		white-space: pre;
	}

	@media (max-width: 767px) {
		.quickstart-shell {
			padding: var(--spacing-sm);
		}

		.quickstart-toolbar {
			align-items: flex-start;
			flex-direction: column;
		}
	}

	@media (min-width: 768px) {
		.docs-page {
			padding: var(--spacing-2xl);
		}

		.docs-header h1 {
			font-size: 3rem;
		}
	}
</style>
