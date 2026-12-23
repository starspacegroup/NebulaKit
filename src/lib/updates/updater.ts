/**
 * Ties the rules in `policy.ts` to a page. Everything it touches is passed in, so it is tested
 * without a browser or SvelteKit. `UpdateWatcher.svelte` supplies the real ones.
 */
import { fullLoadTarget, shouldReload, type Moment, type NavigationLike } from './policy';

export interface UpdaterDeps {
	/** Ask the server for its build. SvelteKit's `updated.check`. */
	check: () => Promise<boolean>;
	held: () => boolean;
	reload: () => void;
	load: (href: string) => void;
	/** Show "a new version is ready" with a button that calls `updateNow`. */
	offer: (updateNow: () => void) => void;
	/** Ask before throwing unsaved work away. */
	confirm: () => Promise<boolean>;
	now?: () => number;
}

export function createUpdater(deps: UpdaterDeps) {
	const now = deps.now ?? Date.now;
	let ready = false;
	let hiddenAt: number | null = null;

	function reloadIf(moment: Moment, hiddenMs = 0): boolean {
		if (!shouldReload({ ready, held: deps.held(), hiddenMs, moment })) return false;
		deps.reload();
		return true;
	}

	async function updateNow(): Promise<void> {
		if (deps.held() && !(await deps.confirm())) {
			deps.offer(() => void updateNow());
			return;
		}
		deps.reload();
	}

	/** Call when the server is known to have a newer build. Offers it once. */
	function setReady(): void {
		if (ready) return;
		ready = true;
		deps.offer(() => void updateNow());
	}

	async function poll(): Promise<void> {
		if (await deps.check()) setReady();
	}

	return {
		setReady,
		poll,
		updateNow,
		async visibility(hidden: boolean): Promise<void> {
			if (hidden) {
				hiddenAt = now();
				return;
			}
			const away = hiddenAt === null ? 0 : now() - hiddenAt;
			hiddenAt = null;
			await poll();
			reloadIf('visible', away);
		},
		/** True when the caller must cancel the client-side navigation: a full load has started. */
		navigate(nav: NavigationLike): boolean {
			const href = fullLoadTarget(nav);
			if (!href || !shouldReload({ ready, held: deps.held(), hiddenMs: 0, moment: 'route' }))
				return false;
			deps.load(href);
			return true;
		}
	};
}
