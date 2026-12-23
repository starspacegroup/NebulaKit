/**
 * When an open page may move to a new build of the app. Pure, so the rules are tested and the
 * browser code stays thin. docs/UPDATES.md.
 *
 * The rule that matters: never while something here would be lost. Otherwise at a moment that
 * already changes the page (going to another page, coming back after a while), never in the middle
 * of looking at one. The button is the person's own word and always works (it asks first when
 * something would be lost).
 */

export type Moment = 'route' | 'visible' | 'tick' | 'button';

export interface Situation {
	/** The server has a newer build than this page. */
	ready: boolean;
	/** Something here would be lost by a reload: unsaved edits, an upload, a call. */
	held: boolean;
	/** How long the page was in the background, ms. Only read for `visible`. */
	hiddenMs: number;
	moment: Moment;
}

/** A page that comes back after this long reloads at once: it is like opening it again. */
export const AWAY_MS = 30_000;

export function shouldReload(s: Situation): boolean {
	if (!s.ready) return false;
	if (s.moment === 'button') return true;
	if (s.held) return false;
	if (s.moment === 'route') return true;
	if (s.moment === 'visible') return s.hiddenMs >= AWAY_MS;
	return false;
}

/** The parts of a SvelteKit `beforeNavigate` argument that the decision reads. */
export interface NavigationLike {
	type: string;
	willUnload: boolean;
	from: { url: URL } | null;
	to: { url: URL } | null;
}

/**
 * The address to load in full instead of this client-side navigation, or null to let it be.
 * Back and forward are left alone (a full load there would rewrite history), and so is a move to an
 * anchor on the same page.
 */
export function fullLoadTarget(nav: NavigationLike): string | null {
	if (!nav.to || nav.willUnload || nav.type === 'popstate') return null;
	const { url } = nav.to;
	const from = nav.from?.url;
	if (url.hash && from && from.pathname === url.pathname && from.search === url.search) return null;
	return url.href;
}
