/**
 * Where keyboard focus goes after a client-side navigation: the page's first `<h1>` inside
 * `<main id="main">`, else `<main>` itself. Either is made focusable with tabindex="-1" (not in
 * the tab order). Scrolling is left to SvelteKit.
 */
export function focusAfterNavigation(doc: Document): HTMLElement | null {
	const main = doc.getElementById('main');
	if (!main) return null;
	const target = main.querySelector<HTMLElement>('h1') ?? main;
	if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
	target.focus({ preventScroll: true });
	return target;
}
