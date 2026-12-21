// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
import type {
	D1Database,
	IncomingRequestCfProperties,
	KVNamespace,
	Queue,
	R2Bucket
} from '@cloudflare/workers-types';

declare global {
	namespace App {
		interface Locals {
			user?: {
				id: string;
				login: string;
				githubLogin?: string;
				simulatedConnections?: string[];
				email: string;
				name?: string;
				avatarUrl?: string;
				isOwner: boolean;
				isAdmin?: boolean;
				/** Extension point for downstream apps that add a tier ABOVE owner.
				 *  NebulaKit never sets it; both `auth-guards.ts` and `stats-guard.ts`
				 *  honour it, and they must agree — see the note in `auth-guards.ts`. */
				isSuperAdmin?: boolean;
				canViewStats?: boolean;
				/** Effective role, re-read from `users` on every request (roles.ts). */
				role?: 'user' | 'admin' | 'superadmin' | 'owner';
				/** Granted admin areas (permissions.ts), re-read on every request. */
				permissions?: string[];
				isPretend?: boolean;
				/** Set by the auth hook while an admin is signed in as this user. The actor is
				 *  re-read from the DB on every request (docs/IMPERSONATION.md). */
				impersonator?: { id: string; login: string; name?: string };
			};
			/** Set by the CMS content route so the page-view hook can attribute the
			 *  view to an item without a second lookup. Unset on every other route,
			 *  which is what keeps `content_view_daily` empty on a site with no CMS
			 *  traffic. */
			viewedContentId?: string;
		}
		interface Platform {
			env: {
				DB: D1Database;
				KV: KVNamespace;
				BUCKET: R2Bucket;
				QUEUE: Queue;
				TURNSTILE_SECRET_KEY?: string;
				TURNSTILE_SITE_KEY?: string;
				GITHUB_CLIENT_ID?: string;
				GITHUB_CLIENT_SECRET?: string;
				GITHUB_OWNER_ID?: string;
				DISCORD_CLIENT_ID?: string;
				DISCORD_CLIENT_SECRET?: string;
				/** Optional Google sign-in. Or set it in the Auth Keys admin (sealed in KV). */
				GOOGLE_CLIENT_ID?: string;
				GOOGLE_CLIENT_SECRET?: string;
				/** "false" closes account creation. Unset = open. Overrides the admin setting. */
				ALLOW_SIGNUPS?: string;
				/** Comma separated emails allowed to sign in (plus the owner). Unset = everyone. */
				LOGIN_ALLOWLIST?: string;
				SESSION_SECRET?: string;
				SETUP_SECRET?: string;
				/** Base64 of 32 random bytes (`bun run generate:encryption-key`). Encrypts
				 *  provider/API secrets stored in KV. Optional: without it a key is generated
				 *  and kept in KV. See docs/ZERO_ENV_SETUP.md. */
				ENCRYPTION_KEY?: string;
				/** Retired key(s), comma separated, still accepted for decryption during rotation. */
				ENCRYPTION_KEY_PREVIOUS?: string;
				/** Where a new contact message is emailed. Unset = no email. */
				CONTACT_NOTIFY_EMAIL?: string;
				/** Opt-in. A stable id for this app; a D1 that belongs to another id is refused.
				 *  See docs/DATABASE_IDENTITY.md. */
				DATABASE_APP_ID?: string;
				DEV_AUTH_BYPASS?: string;
				/** Shared bearer secret for /api/cron/* scheduler endpoints. */
				CRON_SECRET?: string;
				/** Optional PageSpeed Insights API key. Without one PSI still answers,
				 *  at a much lower rate limit. See src/lib/server/lighthouse.ts. */
				PAGESPEED_API_KEY?: string;
				/** SHA-256 (hex) of the Ammoura control room's API key, set when Ammoura
				 *  deploys the site. See packages/security/src/api-keys.ts. */
				ORCHESTRATOR_KEY_SHA256?: string;
				/** Comma-separated extra hostnames an admin redirect may point at (https
				 *  only). The site's own host is always allowed. See src/lib/server/redirects.ts. */
				REDIRECT_ALLOWED_HOSTS?: string;
				/** Where to send vulnerability reports: an email address or an https URL,
				 *  comma-separated for several. Unset means /.well-known/security.txt is a
				 *  404. See src/lib/server/security-txt.ts. */
				SECURITY_CONTACT?: string;
				/** Shop checkout settings, set per site — never read from a request.
				 *  See src/lib/server/site-info.ts. */
				COMMERCE_TAX_RATE_PERCENT?: string;
				COMMERCE_PRICES_INCLUDE_TAX?: string;
				COMMERCE_FLAT_SHIPPING_CENTS?: string;
				STRIPE_SECRET_KEY?: string;
				/** Public key for the cart's on-page card form (docs/CHECKOUT.md). */
				STRIPE_PUBLISHABLE_KEY?: string;
				STRIPE_WEBHOOK_SECRET?: string;
				STRIPE_WEBHOOK_SECRET_PREVIOUS?: string;
				/** `onpage` (default) or `hosted`. See src/lib/server/checkout-mode.ts. */
				CHECKOUT_MODE?: string;
				/** Transactional email (Resend). See src/lib/server/email.ts. */
				RESEND_API_KEY?: string;
				EMAIL_FROM?: string;
				EMAIL_REPLY_TO?: string;
			};
			/** Cloudflare request metadata. `cf.country` is the edge-provided ISO
			 *  3166-1 alpha-2 code used by page-view stats — undefined locally. */
			cf?: IncomingRequestCfProperties;
			context: {
				waitUntil(promise: Promise<any>): void;
			};
			caches: CacheStorage & { default: Cache };
		}
	}

	/** Google Analytics globals, present only after the optional GA tag is
	 *  installed by `src/lib/components/GoogleAnalytics.svelte`. Declared here so
	 *  `installGtag`/`sendPageView` can take the real `window` without a cast —
	 *  see `src/lib/utils/analytics.ts`. */
	interface Window {
		dataLayer?: unknown[];
		gtag?: (...args: unknown[]) => void;
	}
}

export {};
