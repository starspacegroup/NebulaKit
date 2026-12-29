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

const FOCUSABLE =
	'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let modalCount = 0;

/**
 * Make a hand-built modal behave as one (WCAG 2.1.2, 2.4.3, 4.1.2). Put it on the full-screen
 * overlay element; the overlay's first child is the panel. It:
 *  - gives the panel `role="dialog"`, `aria-modal` and a name from its first heading,
 *  - moves focus into the panel, keeps Tab inside it, closes on Escape and on a click on the
 *    backdrop, and returns focus to the control that opened it.
 * Prefer `Dialog` from `$lib/ui` (the native `<dialog>`) for new work.
 */
export function modal(node: HTMLElement, options: { onClose: () => void }) {
	let current = options;
	const opener = document.activeElement as HTMLElement | null;
	const panel = (node.firstElementChild as HTMLElement | null) ?? node;
	panel.setAttribute('role', 'dialog');
	panel.setAttribute('aria-modal', 'true');
	if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
	if (!panel.hasAttribute('aria-labelledby') && !panel.hasAttribute('aria-label')) {
		const heading = panel.querySelector<HTMLElement>('h1, h2, h3');
		if (heading) {
			heading.id ||= `modal-title-${++modalCount}`;
			panel.setAttribute('aria-labelledby', heading.id);
		}
	}

	const focusables = () => [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
	// Land on the first field if there is one, else the first control, else the panel.
	queueMicrotask(() => {
		const list = focusables();
		const field = list.find((el) => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName));
		(field ?? list[0] ?? panel).focus({ preventScroll: true });
	});

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.stopPropagation();
			current.onClose();
			return;
		}
		if (event.key !== 'Tab') return;
		const list = focusables();
		if (list.length === 0) {
			event.preventDefault();
			return;
		}
		const first = list[0];
		const last = list[list.length - 1];
		const active = document.activeElement;
		if (event.shiftKey && (active === first || active === panel)) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && active === last) {
			event.preventDefault();
			first.focus();
		}
	}

	function onClick(event: MouseEvent) {
		if (event.target === node) current.onClose();
	}

	node.addEventListener('keydown', onKeydown);
	node.addEventListener('click', onClick);
	return {
		update(next: { onClose: () => void }) {
			current = next;
		},
		destroy() {
			node.removeEventListener('keydown', onKeydown);
			node.removeEventListener('click', onClick);
			if (opener?.isConnected) opener.focus({ preventScroll: true });
		}
	};
}
