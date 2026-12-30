import adapter from '@sveltejs/adapter-cloudflare';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import {
	VERSIONS_MODULE,
	versionedAppTemplate,
	writeVersionsModule
} from './scripts/lib/asset-versions.mjs';

// The build's name, the same for every process of one build. An open page compares it with the
// server's and takes the new one (docs/UPDATES.md); the service worker names its cache with it.
process.env.APP_BUILD_VERSION ||=
	process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || String(Date.now());

writeVersionsModule();

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		// `pollInterval` backs up UpdateWatcher, which asks each minute while a page is visible.
		version: { name: process.env.APP_BUILD_VERSION, pollInterval: 300_000 },
		// app.html with `?v=<hash>` on each static/ file it names (docs/CACHING.md).
		files: { appTemplate: versionedAppTemplate() },
		// The builder, the shop and the security surface are packages inside this
		// repo (packages/*), versioned on their own so a site can take one update
		// without the others. See planning/BUILDER_AND_COMMERCE.md in the umbrella.
		// Enforces what is safe for every site (see src/lib/server/security-headers.ts).
		csp: {
			mode: 'auto',
			directives: {
				'object-src': ['none'],
				'base-uri': ['self'],
				'frame-ancestors': ['self'],
				// The cart's card form (docs/CHECKOUT.md) is Stripe's frames: the Payment Element from
				// js.stripe.com and 3-D Secure from hooks.stripe.com. Exactly those, nothing wider.
				// script-src / connect-src stay open (security-headers.ts says why); a site that
				// tightens them must add https://js.stripe.com and https://api.stripe.com.
				'frame-src': ['self', 'https://js.stripe.com', 'https://hooks.stripe.com']
			}
		},
		// `src/service-worker.ts` is registered by hand (src/routes/+layout.svelte), and only when
		// `site.offline` is on, so the default install never runs a worker. docs/OFFLINE.md.
		serviceWorker: { register: false },
		alias: {
			'$asset-versions': VERSIONS_MODULE.replace(/\.js$/, ''),
			'@nebulakit/commerce': 'packages/commerce/src',
			'@nebulakit/builder': 'packages/builder/src',
			'@nebulakit/security': 'packages/security/src'
		},
		typescript: {
			// packages/* sit outside src/, so add them to the generated tsconfig or
			// `bun run check` would only see the parts some route happens to import.
			config(tsconfig) {
				tsconfig.include.push('../packages/**/*.ts', '../packages/**/*.svelte');
			}
		},
		adapter: adapter({
			routes: {
				include: ['/*'],
				exclude: ['<all>']
			}
		})
	}
};

export default config;
