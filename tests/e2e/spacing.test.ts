import { expect, test, type Page } from '@playwright/test';

/**
 * Rendered half of the spacing guard. `scripts/spacing.mjs` proves the source
 * uses the scale; this proves the pages that come out of it hold together at
 * phone, tablet, and desktop widths:
 *
 *  - nothing makes the page scroll sideways,
 *  - no text sits closer than the smallest gutter to the viewport edge,
 *  - no two sibling blocks of text overlap.
 *
 * Add a new public page to ROUTES. `tests/unit/spacing-routes.test.ts` fails
 * when a static route is missing from this list.
 */
export const ROUTES = [
	'/',
	'/auctions',
	'/accessibility',
	'/auth/login',
	'/auth/signup',
	'/cart',
	'/chat',
	'/components',
	'/contact',
	'/documentation',
	'/modules',
	'/privacy',
	'/profile',
	'/reset',
	'/shop',
	'/status',
	'/terms',
	'/wishlists'
];

const VIEWPORTS = [
	{ name: 'phone', width: 360, height: 740 },
	{ name: 'tablet', width: 768, height: 1024 },
	{ name: 'desktop', width: 1280, height: 800 }
];

/** The smallest gutter a line of text may keep from the viewport edge. */
const MIN_EDGE = 8;

async function measure(page: Page) {
	return page.evaluate((minEdge) => {
		const vw = document.documentElement.clientWidth;
		const overflow = document.documentElement.scrollWidth - vw;
		const edge: string[] = [];
		const overlaps: string[] = [];
		const blocks: { el: Element; r: DOMRect }[] = []; // one per rendered line
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		const seen = new Set<Element>();
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const el = n.parentElement;
			if (!el || seen.has(el) || !n.textContent?.trim()) continue;
			seen.add(el);
			const cs = getComputedStyle(el);
			// Closed <details> content and content-visibility: hidden stay in the DOM.
			if (!el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })) continue;
			if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
			if (el.closest('[aria-hidden="true"], script, style, .sr-only, [hidden]')) continue;
			// Skip anything scrolled inside its own container or pinned off-screen.
			if (el.closest('pre, code, [style*="overflow"]')) continue;
			const range = document.createRange();
			range.selectNodeContents(n);
			const r = range.getBoundingClientRect();
			if (r.width === 0 || r.height === 0) continue;
			// Only text a reader can actually see: scrolled out of view, clipped by an
			// overflow container, or under a sticky bar does not count.
			if (r.bottom < 0 || r.top > innerHeight) {
				// below the fold is fine to measure; hit-testing needs it on screen
			} else {
				const hit = document.elementFromPoint(
					Math.min(Math.max(r.left + r.width / 2, 0), vw - 1),
					Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1)
				);
				if (hit && !el.contains(hit) && !hit.contains(el)) continue;
			}
			let clipped = false;
			// Start at the element itself: text cut off with an ellipsis is clipped by its own box.
			for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
				const o = getComputedStyle(p);
				if (o.overflowX !== 'visible' || o.overflowY !== 'visible') {
					const pr = p.getBoundingClientRect();
					if (
						r.right > pr.right + 1 ||
						r.left < pr.left - 1 ||
						r.bottom > pr.bottom + 1 ||
						r.top < pr.top - 1
					)
						clipped = true;
				}
			}
			if (clipped) continue;
			if (r.left < 0 || r.right > vw) continue; // off-canvas menus, covered by overflow check
			if (r.left < minEdge || vw - r.right < minEdge) {
				edge.push(
					`${el.tagName.toLowerCase()}.${el.className?.toString().split(' ')[0] ?? ''} "${n.textContent.trim().slice(0, 30)}"`
				);
			}
			for (const line of Array.from(range.getClientRects())) {
				if (line.width <= 0 || line.height <= 0) continue;
				// A tight line-height (a big display number at 0.9) is shorter than the
				// glyph box; what a reader sees as a line is the line-height band.
				const lh = parseFloat(cs.lineHeight);
				const h = Number.isFinite(lh) && lh < line.height ? lh : line.height;
				const top = line.top + (line.height - h) / 2;
				blocks.push({ el, r: new DOMRect(line.left, top, line.width, h) });
			}
		}
		for (let i = 0; i < blocks.length; i++) {
			for (let j = i + 1; j < blocks.length; j++) {
				const a = blocks[i];
				const b = blocks[j];
				if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
				const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
				const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
				// More than a hair of overlap in both axes: text drawn over text.
				if (x > 2 && y > 2) {
					const pos = (e: Element) => getComputedStyle(e).position;
					if (
						['fixed', 'sticky', 'absolute'].includes(pos(a.el)) ||
						['fixed', 'sticky', 'absolute'].includes(pos(b.el))
					)
						continue;
					overlaps.push(
						`"${a.el.textContent?.trim().slice(0, 20)}" <${a.el.tagName.toLowerCase()}> [${Math.round(a.r.left)},${Math.round(a.r.top)} ${Math.round(a.r.width)}x${Math.round(a.r.height)}] over "${b.el.textContent?.trim().slice(0, 20)}" <${b.el.tagName.toLowerCase()}> [${Math.round(b.r.left)},${Math.round(b.r.top)} ${Math.round(b.r.width)}x${Math.round(b.r.height)}]`
					);
				}
			}
		}
		return { overflow, edge: edge.slice(0, 5), overlaps: overlaps.slice(0, 5) };
	}, MIN_EDGE);
}

// Fonts differ between machines: a label that just fits here can overflow on CI.
// Extra letter spacing stands in for a wider font, so it fails on every machine.
for (const { route, width } of [
	{ route: '/documentation', width: 360 },
	{ route: '/components', width: 320 }
]) {
	test(`${route} at ${width}px holds up in a wider font`, async ({ page }) => {
		await page.setViewportSize({ width, height: 740 });
		await page.goto(route, { waitUntil: 'networkidle' });
		await page.addStyleTag({ content: 'body * { letter-spacing: 0.06em !important; }' });
		expect((await measure(page)).overflow, 'page scrolls sideways').toBeLessThanOrEqual(0);
	});
}

for (const vp of VIEWPORTS) {
	test.describe(`spacing at ${vp.name} (${vp.width}px)`, () => {
		test.use({ viewport: { width: vp.width, height: vp.height } });
		for (const route of ROUTES) {
			test(route, async ({ page }) => {
				const res = await page.goto(route, { waitUntil: 'networkidle' });
				// A redirect (sign-in required) lands on a page that must hold up too.
				expect(res?.status() ?? 200).toBeLessThan(500);
				const m = await measure(page);
				expect(m.overflow, 'page scrolls sideways').toBeLessThanOrEqual(0);
				expect(m.edge, 'text touches the viewport edge').toEqual([]);
				expect(m.overlaps, 'text overlaps text').toEqual([]);
			});
		}
	});
}
