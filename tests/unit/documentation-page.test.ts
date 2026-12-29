import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import Page from '../../src/routes/documentation/+page.svelte';

describe('Documentation Page', () => {
	it('renders the primary documentation heading and intro', () => {
		render(Page);
		expect(screen.getByRole('heading', { name: /NebulaKit documentation/i })).toBeInTheDocument();
		expect(
			screen.getByText(/single source of truth for setup, development, and deployment/i)
		).toBeInTheDocument();
	});

	it('includes beginner-friendly start sections', () => {
		render(Page);
		expect(screen.getByRole('heading', { name: /Start Here/i })).toBeInTheDocument();
		expect(
			screen.getByRole('heading', { name: /What You Get Out of the Box/i })
		).toBeInTheDocument();
		expect(screen.getByRole('heading', { name: /How To Use the App/i })).toBeInTheDocument();
		expect(
			screen.getByRole('heading', { name: /Working With AI in This Repo/i })
		).toBeInTheDocument();
		expect(screen.getByRole('heading', { name: /Quick Start/i })).toBeInTheDocument();
		expect(
			screen.getByRole('heading', { name: /Deployment to Cloudflare Pages/i })
		).toBeInTheDocument();
	});

	it('documents how stored secrets are encrypted and how to rotate the key', () => {
		render(Page);

		expect(screen.getByRole('heading', { name: /Secrets at Rest/i })).toBeInTheDocument();
		expect(screen.getAllByText(/ENCRYPTION_KEY_PREVIOUS/).length).toBeGreaterThan(0);
		expect(screen.getByText(/generate:encryption-key/)).toBeInTheDocument();
	});

	it('documents core product features and operator workflows', () => {
		render(Page);

		expect(screen.getByText(/keyboard-first navigation with command palette/i)).toBeInTheDocument();
		expect(screen.getByText(/open the command palette with ctrl\/cmd \+ k/i)).toBeInTheDocument();
		expect(screen.getByText(/chat exposes only enabled entries/i)).toBeInTheDocument();
		expect(
			screen.getByText(/before expecting sign-in or ai features to work/i)
		).toBeInTheDocument();
	});

	it('uses Bun as the sole package manager in quick start', () => {
		render(Page);
		const quickStartSection = screen
			.getByRole('heading', { name: /Quick Start/i })
			.closest('section');

		expect(quickStartSection).toBeTruthy();

		const scoped = within(quickStartSection as HTMLElement);

		expect(scoped.getByText(/is the recommended default for this repo/i)).toBeInTheDocument();
		expect(scoped.getByRole('link', { name: /^bun$/i })).toHaveAttribute('href', 'https://bun.sh');
		expect(scoped.getByText(/install dependencies/i)).toBeInTheDocument();
		expect(scoped.getAllByText(/^bun$/i).length).toBeGreaterThan(0);
		expect(scoped.getByText(/^install$/i)).toBeInTheDocument();
		expect(scoped.getByText(/^run dev$/i)).toBeInTheDocument();
		expect(quickStartSection?.textContent).not.toMatch(/\bnpm\b/i);
	});

	it('explains how to use ai assistance safely in this repository', () => {
		render(Page);

		expect(
			screen.getByText(/treat ai as a fast pair programmer, not as a source of truth/i)
		).toBeInTheDocument();
		expect(
			screen.getByText(/point the assistant at a concrete file, route, failing test, or command/i)
		).toBeInTheDocument();
		expect(screen.getByText(/ask it to write or update tests first/i)).toBeInTheDocument();
		expect(
			screen.getByText(/always finish by running check, tests, and coverage/i)
		).toBeInTheDocument();
	});

	it('documents the admin analytics surface and its privacy stance', () => {
		render(Page);

		const statsSection = screen
			.getByRole('heading', { name: /Admin Analytics/i })
			.closest('section');
		expect(statsSection).toBeTruthy();

		const scoped = within(statsSection as HTMLElement);

		expect(scoped.getAllByText('/admin').length).toBeGreaterThan(0);
		// The privacy posture is the reason this ships instead of a GA tag, so it
		// has to be stated on the page users actually read.
		expect(
			scoped.getByText(/no cookies, no identifiers, and no IP addresses/i)
		).toBeInTheDocument();
		expect(scoped.getAllByText(/can_view_stats/i).length).toBeGreaterThan(0);
		expect(scoped.getAllByText(/CRON_SECRET/i).length).toBeGreaterThan(0);
		// content_view_daily is the only counter that grows with the catalogue, so
		// an operator has to be told before they turn it on, not after.
		expect(scoped.getAllByText(/Top content/i).length).toBeGreaterThan(0);
		expect(
			scoped.getByText(/grows with your catalogue rather than with a fixed list/i)
		).toBeInTheDocument();
	});

	// AGENTS.md §7 — the admin landing page and the settings page are user-visible
	// admin routes, so the documentation has to say where each lives.
	it('documents the admin dashboard and settings pages', () => {
		render(Page);

		const card = screen.getByRole('heading', { name: 'Account and Admin Flow' }).parentElement;
		const scoped = within(card as HTMLElement);

		expect(scoped.getByText('/admin/settings')).toBeInTheDocument();
		expect(scoped.getByText(/opens on the stats dashboard/i)).toBeInTheDocument();
		expect(scoped.getByText(/OAuth authentication\s+keys/i)).toBeInTheDocument();
	});

	// AGENTS.md §7 — the stats token and /api/stats/summary are a user-visible
	// admin and integration surface, so the documentation has to say how an
	// external dashboard gets in and that the token is shown once.
	it('documents the stats token and the summary endpoint', () => {
		render(Page);

		const scoped = within(
			screen.getByRole('heading', { name: /Admin Analytics/i }).closest('section') as HTMLElement
		);

		expect(
			scoped.getByRole('heading', { name: /Reading Stats From a Dashboard/i })
		).toBeInTheDocument();
		expect(scoped.getAllByText(/\/api\/stats\/summary/).length).toBeGreaterThan(0);
		expect(scoped.getByText(/it is shown once, and only its hash is stored/i)).toBeInTheDocument();
		expect(scoped.getByText(/never issued one answers 401/i)).toBeInTheDocument();
	});

	// AGENTS.md §7 — /admin/scheduled-jobs, the cron Worker and CRON_SECRET are a
	// user-visible admin route and a deployment step, so the documentation has to say so.
	it('documents the cron Worker and the scheduled jobs admin page', () => {
		render(Page);
		const scoped = within(
			screen
				.getByRole('heading', { name: /Scheduled Jobs/i, level: 2 })
				.closest('section') as HTMLElement
		);

		expect(scoped.getAllByText(/cron-worker\//).length).toBeGreaterThan(0);
		expect(scoped.getByText('/admin/scheduled-jobs')).toBeInTheDocument();
		expect(scoped.getByText(/wrangler secret put CRON_SECRET/)).toBeInTheDocument();
		expect(scoped.getByText('0023_scheduled_job_runs.sql')).toBeInTheDocument();
	});

	// AGENTS.md §7 — /admin/pages, /admin/api-keys, /p/[slug] and /api/v1 are
	// user-visible routes, and the shop's env vars are bindings an operator sets.
	it('documents the shop, the page builder, API keys and the site API', () => {
		render(Page);
		const scoped = within(
			screen
				.getByRole('heading', { name: /Shop, Pages and the Site API/i })
				.closest('section') as HTMLElement
		);
		for (const text of [
			'/admin/pages',
			'/admin/api-keys',
			'/p/[slug]',
			'/api/v1/openapi.json',
			'POST /api/v1/checkout',
			'COMMERCE_TAX_RATE_PERCENT',
			'STRIPE_WEBHOOK_SECRET',
			'ORCHESTRATOR_KEY_SHA256',
			'GET /api/v1/orders/[id]/status',
			'RESEND_API_KEY',
			'checkout.session.async_payment_failed',
			'STRIPE_PUBLISHABLE_KEY',
			'CHECKOUT_MODE',
			'payment_intent.succeeded',
			'charge.refunded',
			'POST /api/v1/checkout/cancel',
			'/admin/orders'
		]) {
			expect(scoped.getAllByText(text).length).toBeGreaterThan(0);
		}
		expect(scoped.getByText(/Security updates are forced to every site/i)).toBeInTheDocument();
	});

	// AGENTS.md §7 — /admin/settings/pricing, the quote endpoint and the pricing scopes.
	it('documents regional pricing', () => {
		render(Page);
		const scoped = within(
			screen
				.getByRole('heading', { name: /Shop, Pages and the Site API/i })
				.closest('section') as HTMLElement
		);
		for (const text of [
			'/admin/settings/pricing',
			'POST /api/v1/checkout/quote',
			'GET/PUT /api/v1/pricing',
			'pricing:read',
			'pricing:write',
			'bun run update:price-index'
		]) {
			expect(scoped.getAllByText(text).length).toBeGreaterThan(0);
		}
		expect(scoped.getByText(/it only ever lowers a price/i)).toBeInTheDocument();
		expect(scoped.getByText(/least generous\s+country/i)).toBeInTheDocument();
	});

	// AGENTS.md §7 — /admin/redirects is a user-visible admin route and
	// REDIRECT_ALLOWED_HOSTS is a binding an operator sets.
	it('documents the redirect manager', () => {
		render(Page);
		const scoped = within(
			screen
				.getByRole('heading', { name: /Shop, Pages and the Site API/i })
				.closest('section') as HTMLElement
		);
		for (const text of ['/admin/redirects', '0024_redirects.sql', 'REDIRECT_ALLOWED_HOSTS']) {
			expect(scoped.getAllByText(text).length).toBeGreaterThan(0);
		}
		expect(scoped.getByText(/Loops and off-site targets are refused/i)).toBeInTheDocument();
	});

	it('documents the security.txt contact and that it is off until configured', () => {
		render(Page);
		const scoped = within(
			screen
				.getByRole('heading', { name: /Shop, Pages and the Site API/i })
				.closest('section') as HTMLElement
		);
		expect(scoped.getAllByText('/.well-known/security.txt').length).toBeGreaterThan(0);
		expect(scoped.getAllByText('SECURITY_CONTACT').length).toBeGreaterThan(0);
		expect(scoped.getByText(/Until then the path answers 404/)).toBeInTheDocument();
	});

	it('documents the canonical host redirect and noindex rule', () => {
		render(Page);
		const scoped = within(
			screen
				.getByRole('heading', { name: /Shop, Pages and the Site API/i })
				.closest('section') as HTMLElement
		);
		expect(scoped.getByRole('heading', { name: 'Canonical host' })).toBeInTheDocument();
		expect(scoped.getAllByText('site.url').length).toBeGreaterThan(0);
		expect(scoped.getByText(/X-Robots-Tag: noindex/)).toBeInTheDocument();
	});

	// AGENTS.md §7 — /admin/analytics is a user-visible admin surface, so the
	// documentation has to describe it and keep describing it.
	it('documents the optional Google Analytics connection', () => {
		render(Page);

		const scoped = within(
			screen.getByRole('heading', { name: /Admin Analytics/i }).closest('section') as HTMLElement
		);

		expect(scoped.getAllByText('/admin/analytics').length).toBeGreaterThan(0);
		expect(scoped.getByText(/Optional, and off until you turn it on/i)).toBeInTheDocument();
		// Both accepted inputs, because the whole point of the field is that the
		// admin does not have to know which one Google gave them.
		expect(scoped.getAllByText('G-ABCD123456').length).toBeGreaterThan(0);
		expect(scoped.getAllByText('gtag.js').length).toBeGreaterThan(0);
		// The exclusions and the privacy consequence are the two things an
		// operator gets wrong if nobody tells them.
		expect(scoped.getByText(/loads on public pages only/i)).toBeInTheDocument();
		expect(
			scoped.getByText(/review your privacy policy and add\s+a consent banner/i)
		).toBeInTheDocument();
	});

	it('lists analytics among the out-of-the-box capabilities', () => {
		render(Page);

		// The bullet wraps the route in <code>, so match on the element's whole
		// text rather than a single text node.
		expect(
			screen.getByText((_content, element) => {
				if (element?.tagName !== 'LI') return false;
				return /first-party, cookie-free analytics at\s*\/admin\b/i.test(element.textContent ?? '');
			})
		).toBeInTheDocument();
	});

	it('documents migration workflow with immutable migration guidance', () => {
		render(Page);
		expect(screen.getByRole('heading', { name: /Database Migrations/i })).toBeInTheDocument();
		expect(screen.getByText(/never edit or delete existing migration files/i)).toBeInTheDocument();
		expect(screen.getAllByText(/db:migrate:local/i).length).toBeGreaterThan(0);
	});

	it('contains links to key project docs and repository', () => {
		render(Page);

		expect(screen.getByRole('link', { name: /README/i })).toHaveAttribute(
			'href',
			'https://github.com/starspacegroup/NebulaKit/blob/main/README.md'
		);
		expect(screen.getByRole('link', { name: /Contributing Guide/i })).toHaveAttribute(
			'href',
			'https://github.com/starspacegroup/NebulaKit/blob/main/CONTRIBUTING.md'
		);
		expect(screen.getByRole('link', { name: /GitHub repository/i })).toHaveAttribute(
			'href',
			'https://github.com/starspacegroup/NebulaKit'
		);
	});

	it('renders the page root and section navigation', () => {
		render(Page);
		expect(document.querySelector('.docs-page')).toBeInTheDocument();
		expect(
			screen.getByRole('navigation', { name: /documentation navigation/i })
		).toBeInTheDocument();
	});

	// The widget board shipped without a word about it here, and the nav had no way
	// to reach it. Every anchor in the nav must land on a real section, or the page
	// promises content it does not have.
	describe('drag and drop section', () => {
		it('documents the board, its keyboard control, and the inert-state rule', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /^drag and drop$/i })
				.closest('section') as HTMLElement;

			expect(section).toBeTruthy();
			expect(section.id).toBe('drag-and-drop');
			expect(section.textContent).toMatch(/WidgetBoard/);
			expect(section.textContent).toMatch(/use:draggable/);
			expect(section.textContent).toMatch(/arrow up and down/i);
			expect(section.textContent).toMatch(/must never be written into/i);
		});

		it('says the kit ships standard widgets, shown at /components', () => {
			render(Page);
			const section = document.getElementById('drag-and-drop') as HTMLElement;
			expect(section.textContent).not.toMatch(/ships empty/i);
			expect(section.textContent).toMatch(/clock.*checklist.*meter/is);
		});

		it('points every navigation anchor at a section that exists', () => {
			render(Page);
			const nav = screen.getByRole('navigation', { name: /documentation navigation/i });
			const anchors = Array.from(nav.querySelectorAll('a[href^="#"]'));

			expect(anchors.length).toBeGreaterThan(0);
			for (const anchor of anchors) {
				const id = anchor.getAttribute('href')!.slice(1);
				expect(document.getElementById(id), `#${id} has no section`).toBeTruthy();
			}
		});
	});

	// AGENTS.md §7 — this page shipped a claim that auth runs on @auth/sveltekit.
	// It never did: sessions are issued by this app (src/lib/utils/session.ts) and
	// the OAuth callbacks are hand-written under src/routes/api/auth/. The package
	// was an unused dependency, so the docs pointed operators at a library that was
	// not in the request path. Pin the accurate description down.
	describe('authentication section', () => {
		it('describes the built-in session auth rather than naming an auth library', () => {
			render(Page);

			const section = screen
				.getByRole('heading', { name: /Authentication and Setup Flow/i })
				.closest('section') as HTMLElement;
			expect(section).toBeTruthy();

			expect(section.textContent).not.toMatch(/@auth\/sveltekit|Auth\.js/i);
			expect(within(section).getByText(/built into this app/i)).toBeInTheDocument();
		});

		it('lists the sign-in methods the app actually implements', () => {
			render(Page);

			const section = screen
				.getByRole('heading', { name: /Authentication and Setup Flow/i })
				.closest('section') as HTMLElement;
			const scoped = within(section);

			expect(scoped.getByText(/email and password/i)).toBeInTheDocument();
			expect(scoped.getAllByText(/GitHub, Discord and Google/i).length).toBeGreaterThan(0);
			expect(scoped.getByText('/auth/signup')).toBeInTheDocument();
		});

		it('documents opaque sessions and protected setup operations', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /Authentication and Setup Flow/i })
				.closest('section') as HTMLElement;

			expect(section.textContent).toMatch(/unsigned opaque session token/i);
			expect(section.textContent).toMatch(/SESSION_SECRET/);
			expect(section.textContent).toMatch(/SETUP_SECRET/);
			expect(section.textContent).toMatch(/unexpired one-time state in D1/i);
			expect(section.textContent).toMatch(/atomically consume that state/i);
			expect(section.textContent).toMatch(/Discord and Google do not bootstrap ownership/i);
			expect(section.textContent).toMatch(/owner-only/i);
			expect(section.textContent).toMatch(/revokes every active D1\s+session/i);
		});
	});

	describe('content, AI, and abuse-control contracts', () => {
		it('documents private CMS behavior and configured model enforcement', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /What You Get Out of the Box/i })
				.closest('section') as HTMLElement;

			expect(section.textContent).toMatch(/private CMS content types[\s\S]*404/i);
			expect(section.textContent).toMatch(/enabled[\s\S]*known model allowlist/i);
			expect(section.textContent).toMatch(/unknown or disabled\s+models are rejected/i);
		});

		it('documents paired Turnstile configuration and voice history persistence', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /What You Get Out of the Box/i })
				.closest('section') as HTMLElement;

			expect(section.textContent).toMatch(/TURNSTILE_SITE_KEY/);
			expect(section.textContent).toMatch(/TURNSTILE_SECRET_KEY/);
			expect(section.textContent).toMatch(/partial configuration fails closed/i);
			expect(section.textContent).toMatch(/voice transcripts[\s\S]*same conversation history/i);
		});
	});

	// AGENTS.md §8 — the agent-discovery surfaces are user-visible features, so
	// /documentation has to describe them and keep describing them.
	describe('agent readiness section', () => {
		it('documents the section and links every published discovery surface', () => {
			render(Page);

			expect(screen.getByRole('heading', { name: /Agent Readiness/i })).toBeInTheDocument();

			const surfaces: Array<[RegExp, string]> = [
				[/\/robots\.txt/, '/robots.txt'],
				[/\/sitemap\.xml/, '/sitemap.xml'],
				[/api-catalog/, '/.well-known/api-catalog'],
				[/agent-skills/, '/.well-known/agent-skills/index.json'],
				[/auth\.md/, '/auth.md'],
				[/api\/health/, '/api/health']
			];

			for (const [name, href] of surfaces) {
				expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
			}
		});

		it('explains markdown negotiation', () => {
			render(Page);
			expect(
				screen.getByRole('heading', { name: /Reading pages as Markdown/i })
			).toBeInTheDocument();
			expect(screen.getAllByText(/Accept: text\/markdown/i).length).toBeGreaterThan(0);
			expect(screen.getAllByText(/x-markdown-tokens/i).length).toBeGreaterThan(0);
		});

		it('explains the WebMCP tools and their limits', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /Agent Readiness/i })
				.closest('section') as HTMLElement;
			expect(
				within(section).getByRole('heading', { name: /In-browser tools/i })
			).toBeInTheDocument();
			expect(within(section).getByText(/read-and-navigate only/i)).toBeInTheDocument();
			expect(section.textContent).toMatch(/public sitemap allowlist/i);
			expect(section.textContent).toMatch(/browser credentials omitted/i);
		});

		it('documents scheduled publishing', () => {
			render(Page);
			expect(screen.getByText(/Scheduled publishing:/i)).toBeInTheDocument();
			expect(document.body.textContent).toMatch(/docs\/CMS_SCHEDULING\.md/);
			expect(document.body.textContent).toMatch(/api\/cron\/publish-scheduled/);
		});

		it('lists the endpoints published by the API catalog', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /Agent Readiness/i })
				.closest('section') as HTMLElement;

			for (const endpoint of [
				'/api/contact-form-submissions',
				'/api/health',
				'/api/cms/types',
				'/api/chat/models',
				'/api/chat/stream'
			]) {
				expect(section.textContent).toContain(endpoint);
			}
		});

		it('warns that the shipped content policy allows AI training', () => {
			// A downstream site with proprietary content must be told to change this
			// before launch; burying it would be a defect.
			render(Page);
			expect(screen.getByRole('heading', { name: /Content usage policy/i })).toBeInTheDocument();
			expect(screen.getAllByText(/ai-train=yes/i).length).toBeGreaterThan(0);
			expect(screen.getAllByText(/CONTENT_SIGNAL/i).length).toBeGreaterThan(0);
		});

		it('flags DNS-AID as the step that must be done by hand', () => {
			render(Page);
			expect(screen.getByText(/DNS-based discovery \(DNS-AID\)/i)).toBeInTheDocument();
		});

		it('distinguishes URL discovery from binding-dependent health', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /Agent Readiness/i })
				.closest('section') as HTMLElement;

			expect(
				within(section).getByText(/without per-domain URL configuration/i)
			).toBeInTheDocument();
			expect(section.textContent).toMatch(/placeholder Cloudflare bindings[\s\S]*503/i);
		});

		it('is reachable from the section navigation', () => {
			render(Page);
			const nav = screen.getByRole('navigation', { name: /documentation navigation/i });
			expect(within(nav).getByRole('link', { name: /Agent Readiness/i })).toHaveAttribute(
				'href',
				'#agent-readiness'
			);
		});
	});

	describe('Modules section', () => {
		it('documents the import, every group, and the live gallery', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /^modules$/i })
				.closest('section') as HTMLElement;
			expect(section.id).toBe('modules');
			expect(section.textContent).toMatch(/\$lib\/modules/);
			expect(section.querySelector('a[href="/modules"]')).toBeTruthy();
			for (const group of [
				'Account',
				'Settings',
				'Marketing',
				'App shell',
				'Data & teams',
				'Commerce'
			]) {
				expect(section.textContent).toContain(group);
			}
		});
	});

	describe('UI kit section', () => {
		it('documents the import, the toaster, and the live catalog', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /^ui kit$/i })
				.closest('section') as HTMLElement;
			expect(section.id).toBe('ui-kit');
			expect(section.textContent).toMatch(/\$lib\/ui/);
			expect(section.textContent).toMatch(/<Toaster \/>/);
			expect(section.querySelector('a[href="/components"]')).toBeTruthy();
		});

		it('lists every group of the kit, including the larger components', () => {
			render(Page);
			const section = screen
				.getByRole('heading', { name: /^ui kit$/i })
				.closest('section') as HTMLElement;
			for (const name of [
				'Command',
				'Combobox',
				'DatePicker',
				'Sheet',
				'Sidebar',
				'Resizable',
				'DataTable',
				'LineChart'
			]) {
				expect(section.textContent).toContain(name);
			}
			expect(section.textContent).toMatch(/Layout/);
			expect(section.textContent).toMatch(/MIT-licensed/);
			expect(section.textContent).toMatch(/CodeBlock\s+\(highlighted code/);
		});
	});

	// AGENTS.md §7 — the role ladder and per-area permissions are an admin
	// change, so the page has to say how they work and what upgrading does.
	it('documents the role ladder and per-area permissions', () => {
		render(Page);

		const section = screen
			.getByRole('heading', { name: /Roles and Permissions/i })
			.closest('section');
		expect(section).toBeTruthy();
		const scoped = within(section as HTMLElement);

		expect(scoped.getByText(/strictly below you/i)).toBeInTheDocument();
		expect(scoped.getAllByText(/GITHUB_OWNER_ID/).length).toBeGreaterThan(0);
		expect(scoped.getAllByText('users-manage').length).toBeGreaterThan(0);
		expect(scoped.getAllByText('0021').length).toBeGreaterThan(0);
		expect(scoped.getAllByText(/requirePermission/).length).toBeGreaterThan(0);
	});

	it('documents the admin time zone, its cookie and what cannot be re-bucketed', () => {
		render(Page);
		expect(screen.getByRole('heading', { name: /Admin Time Zone/i })).toBeInTheDocument();
		const text = document.body.textContent ?? '';
		expect(text).toMatch(/tz<\/code>|tz cookie|`tz`|tz\s+cookie/);
		expect(text).toMatch(/UTC days/);
		expect(text).toMatch(/their\s+own\s+zone/);
		expect(text).toMatch(/docs\/ADMIN_TIMEZONE\.md/);
	});

	it('documents the audit log, its privacy limits and its retention endpoint', () => {
		render(Page);
		const section = screen.getByRole('heading', { name: /^Audit Log$/ }).closest('section');
		expect(section).toBeTruthy();
		const text = section?.textContent ?? '';
		expect(text).toMatch(/never a secret value/i);
		expect(text).toMatch(/never page views/i);
		expect(text).toMatch(/\/api\/cron\/prune-audit/);
		expect(text).toMatch(/365 days/);
	});

	it('documents sign-in tracking as opt-in with its privacy limits', () => {
		render(Page);
		const section = screen.getByRole('heading', { name: /^Sign-in Tracking$/ }).closest('section');
		expect(section).toBeTruthy();
		const text = section?.textContent ?? '';
		expect(text).toMatch(/off by default/i);
		expect(text).toMatch(/IP address/);
		expect(text).toMatch(/never the raw browser string/i);
		expect(text).toMatch(/90 days/);
		expect(text).toMatch(/never\s+block a sign-in/i);
	});

	it('documents the landing page families and their CLI', () => {
		render(Page);
		expect(screen.getByRole('link', { name: '/who' })).toHaveAttribute('href', '/who');
		expect(screen.getByText(/bun run landing report/)).toBeInTheDocument();
		expect(screen.getByText(/Example Co\. pages are marked/)).toBeInTheDocument();
	});
});

// AGENTS.md §7 — the feed routes, the Google admin page, migration 0037 and the sync job are
// user-visible, so the documentation has to say where each lives and what is off by default.
describe('Documentation Page: Google listings', () => {
	it('documents the feeds, the health page, the markup and the optional sync', () => {
		render(Page);
		const scoped = within(
			screen
				.getByRole('heading', { name: 'Google Listings', level: 2 })
				.closest('section') as HTMLElement
		);
		for (const text of [
			'/feeds/google-products.xml',
			'/feeds/google-products.tsv',
			'/admin/products/google',
			'/api/cron/google-merchant-sync',
			'google-merchant-sync',
			'docs/GOOGLE_LISTINGS.md',
			'packages/commerce/src/google-listing.ts',
			'0037'
		]) {
			expect(scoped.getAllByText(text).length, text).toBeGreaterThan(0);
		}
		expect(scoped.getByText(/never in D1/i)).toBeInTheDocument();
		expect(
			scoped.getByRole('heading', { name: /Merchant API sync \(optional, off\)/ })
		).toBeInTheDocument();
		expect(
			scoped.getByText(/the price on the page, the price in the cart and the price in the feed/i)
		).toBeInTheDocument();
	});

	it('links to the section from the contents', () => {
		render(Page);
		expect(screen.getByRole('link', { name: 'Google Listings' })).toHaveAttribute(
			'href',
			'#google-listings'
		);
	});
	describe('sidebar', () => {
		it('groups the sections and marks the current one', () => {
			render(Page);
			const nav = screen.getByRole('navigation', { name: /documentation navigation/i });
			expect(within(nav).getByText(/Get started/i)).toBeInTheDocument();
			expect(within(nav).getByText(/Ship it/i)).toBeInTheDocument();
			// Exactly one link is current. Which one depends on scroll position, and jsdom has none.
			expect(nav.querySelectorAll('a[aria-current="location"]')).toHaveLength(1);
		});

		it('opens and closes the phone nav from the "On this page" button', async () => {
			const { default: userEvent } = await import('@testing-library/user-event');
			render(Page);
			const toggle = screen.getByRole('button', { name: /on this page/i });
			expect(toggle).toHaveAttribute('aria-expanded', 'false');
			await userEvent.click(toggle);
			expect(toggle).toHaveAttribute('aria-expanded', 'true');
			await userEvent.click(
				within(screen.getByRole('navigation', { name: /documentation navigation/i })).getByRole(
					'link',
					{ name: 'Quick start' }
				)
			);
			expect(toggle).toHaveAttribute('aria-expanded', 'false');
		});

		it('documents auctions and the tooling scripts', () => {
			render(Page);
			const section = document.getElementById('auctions') as HTMLElement;
			expect(section.textContent).toMatch(/settle-auctions/);
			expect(section.textContent).toMatch(/proxy bidding/i);
			expect(document.getElementById('commands')!.textContent).toMatch(/build:ci/);
		});
	});
});
