<script lang="ts">
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import { site } from '$lib/site.config';
	const lastUpdated = 'December 19, 2026';
	const issuesUrl = `https://github.com/${site.repo}/issues`;
</script>

<SharingMeta
	title="Accessibility Statement"
	description="Accessibility statement for {site.name}: the standard we build to, how we check it, known limits, and how to report a barrier."
/>

<div class="legal-page">
	<div class="legal-container">
		<header class="legal-header">
			<h1>Accessibility Statement</h1>
			<p class="legal-updated">Last updated: {lastUpdated}</p>
		</header>

		<section class="legal-section">
			<h2>Our goal</h2>
			<p>
				{site.name} aims to be usable by everyone, including people who use a keyboard, a screen reader,
				magnification, voice control, or a high-contrast display. The standard we build to is the Web
				Content Accessibility Guidelines (WCAG) 2.2, Level AA.
			</p>
		</section>

		<section class="legal-section">
			<h2>How we check</h2>
			<p>
				Every change runs through automated checks before it merges: an axe-core scan of every page
				in light and dark themes, at desktop and phone widths, in open dialogs, menus and forms;
				colour-contrast and spacing validation of the design tokens; and compiler checks on the
				markup. We also keep a written manual checklist for keyboard-only use, screen readers, zoom,
				forced colours and reduced motion.
			</p>
			<p>
				Automated tools find only part of the problems that WCAG covers. This statement describes
				our target and our process. It is not a certificate, and it does not claim that every page
				meets every criterion at all times.
			</p>
		</section>

		<section class="legal-section">
			<h2>What you can expect</h2>
			<ul>
				<li>A link at the top of each page that skips straight to the main content</li>
				<li>A visible focus outline on every control, and full keyboard operation</li>
				<li>Text and controls that meet the WCAG contrast ratios in both themes</li>
				<li>Animation that stops when your device asks for reduced motion</li>
				<li>Dialogs that keep focus inside, close with Escape, and return focus when closed</li>
				<li>Form fields with labels, and error messages that are announced</li>
				<li>Pages that reflow at 320 CSS pixels wide without sideways scrolling</li>
			</ul>
		</section>

		<section class="legal-section">
			<h2>Known limits</h2>
			<p>
				Content that site owners add themselves, such as uploaded images, embedded video, and
				third-party widgets, can fall short even when the page around it is sound. We ask for
				alternative text on images in the editor, but we cannot judge whether it is a good
				description. Pages and files from other organisations that we link to are outside our
				control.
			</p>
		</section>

		<section class="legal-section">
			<h2>Report a barrier</h2>
			<p>
				If something on this site is hard or impossible for you to use, please tell us. Use the
				<a href="/contact">contact form</a>
				or <a href={issuesUrl} target="_blank" rel="noopener noreferrer">open an issue</a>. Say
				which page you were on, what you tried to do, and which browser or assistive technology you
				used. We read every report and will say what we can do and when.
			</p>
		</section>

		<section class="legal-section">
			<h2>Related pages</h2>
			<p>
				See our <a href="/privacy">Privacy Policy</a> and
				<a href="/terms">Terms of Service</a>.
			</p>
		</section>
	</div>
</div>

<style>
	.legal-page {
		min-height: 100vh;
		padding: var(--spacing-xl) var(--spacing-md);
		background-color: var(--color-background);
	}

	.legal-container {
		max-width: var(--layout-prose-max-width);
		margin: 0 auto;
	}

	.legal-header {
		text-align: center;
		margin-bottom: var(--spacing-2xl);
		padding-bottom: var(--spacing-xl);
		border-bottom: 1px solid var(--color-border);
	}

	.legal-header h1 {
		font-size: 2.5rem;
		font-weight: 700;
		color: var(--color-text);
		margin-bottom: var(--spacing-sm);
	}

	.legal-updated {
		color: var(--color-text-secondary);
		font-size: 0.9375rem;
	}

	.legal-section {
		margin-bottom: var(--spacing-2xl);
	}

	.legal-section h2 {
		font-size: 1.5rem;
		font-weight: 600;
		color: var(--color-text);
		margin-bottom: var(--spacing-md);
	}

	.legal-section p {
		color: var(--color-text-secondary);
		line-height: 1.7;
		margin-bottom: var(--spacing-md);
	}

	.legal-section ul {
		color: var(--color-text-secondary);
		margin-left: var(--spacing-xl);
		margin-bottom: var(--spacing-md);
	}

	.legal-section li {
		margin-bottom: var(--spacing-sm);
		line-height: 1.6;
	}

	/* Underlined at rest, not only on hover: colour alone cannot carry a link
	   inside a block of prose (WCAG 1.4.1 Use of Colour). */
	.legal-section a {
		color: var(--color-primary);
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}

	.legal-section a:hover {
		text-decoration-thickness: 2px;
	}

	@media (min-width: 768px) {
		.legal-page {
			padding: var(--spacing-2xl);
		}

		.legal-header h1 {
			font-size: 3rem;
		}
	}
</style>
