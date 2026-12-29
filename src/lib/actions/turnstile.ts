/**
 * `use:turnstileWidget={siteKey}` renders a Cloudflare Turnstile challenge
 * into the element, loading Cloudflare's script once.
 *
 * Explicit rendering, not the `class="cf-turnstile"` auto-render: the script
 * scans the page only once, when it first loads, so a form that appears later
 * (a client-side navigation back to the page) would get an empty widget and
 * fail the bot check on its first submit. The widget adds its token to the
 * enclosing form as `cf-turnstile-response`.
 */

export const TURNSTILE_SCRIPT =
	'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export interface TurnstileApi {
	render(element: HTMLElement, options: { sitekey: string }): string | null | undefined;
	remove(widgetId: string): void;
}

type TurnstileWindow = Window & { turnstile?: TurnstileApi };

let loading: Promise<TurnstileApi> | null = null;

/** Load Cloudflare's script once; later calls share the same promise. */
export function loadTurnstile(win: TurnstileWindow = window): Promise<TurnstileApi> {
	if (win.turnstile) return Promise.resolve(win.turnstile);
	if (loading) return loading;
	loading = new Promise<TurnstileApi>((resolve, reject) => {
		const script = win.document.createElement('script');
		script.src = TURNSTILE_SCRIPT;
		script.async = true;
		script.onload = () => {
			if (win.turnstile) resolve(win.turnstile);
			else {
				loading = null;
				reject(new Error('Turnstile loaded without its API'));
			}
		};
		script.onerror = () => {
			loading = null;
			reject(new Error('Turnstile failed to load'));
		};
		win.document.head.appendChild(script);
	});
	return loading;
}

/** Test seam: forget a pending or finished load. */
export function resetTurnstileLoader(): void {
	loading = null;
}

export function turnstileWidget(node: HTMLElement, siteKey: string) {
	let widgetId: string | null | undefined;
	let destroyed = false;
	loadTurnstile()
		.then((api) => {
			if (!destroyed) widgetId = api.render(node, { sitekey: siteKey });
		})
		// No widget means no token; the server refuses the post and says try again.
		.catch(() => {});
	return {
		destroy() {
			destroyed = true;
			const api = (window as TurnstileWindow).turnstile;
			if (widgetId && api) api.remove(widgetId);
		}
	};
}
