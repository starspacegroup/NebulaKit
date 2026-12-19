# Accessibility

**Standard:** WCAG 2.2 Level AA. That is the level the US Department of Justice names in its ADA Title II
rule and the level courts and procurement checklists use.

**What this document is not.** Automated tools find only part of the WCAG problems. Studies put the share
at roughly a third to a half of success criteria. This project has a hard automated gate **and** a written
manual checklist. Together they are a process. They are not a certificate, and nothing here is a claim of
full ADA compliance. The public statement at `/accessibility` says the same.

## The layers

| Layer                | What it checks                                                                                                                                | Command                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Static               | Svelte a11y compiler warnings fail the check; every `svelte-ignore` is listed with a reason                                                   | `bun run check` (`--fail-on-warnings`), `tests/unit/a11y-static.test.ts`      |
| Unit (no browser)    | axe over every `$lib/ui` element and widget, as `/components` renders them                                                                    | `bunx vitest run tests/unit/a11y-ui-kit.test.ts`                              |
| Source contracts     | Focus ring, target size, reduced motion, forced colours, dialogs, labels, alt text, `lang`, landmarks                                         | `tests/unit/a11y-wcag22.test.ts`, `tests/unit/accessibility-contract.test.ts` |
| Rendered (axe)       | Every page, light and dark, 1280 and 375 px, with the tags below                                                                              | `bun run test:a11y`                                                           |
| Rendered (behaviour) | Open dialogs, palette, menus, toasts, validation errors, focus trap and restore, 320 px reflow, text spacing, target size, focus not obscured | `bun run test:a11y` (`tests/e2e/accessibility-states.test.ts`)                |
| Tokens               | Colour contrast of every theme token pair                                                                                                     | `bun run validate:contrast`                                                   |
| Tokens               | Spacing on the scale                                                                                                                          | `bun run validate:spacing`                                                    |

axe runs with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` and `best-practice`. The
target is **zero violations**.

## No quiet exemptions

- There is no rule disabled in the browser gate and no `exclude()` selector.
- The unit layer switches off two rules that need a layout engine: `color-contrast` (covered by
  `validate:contrast` and by the browser gate) and `region` (a demo fragment is not a page).
- A single finding may be waived in `tests/a11y/allowlist.ts`: one rule, one selector, one route, a written
  reason. A test per entry fails when the finding no longer appears, so a waiver cannot outlive its cause.
  The list is empty today. Fix the page instead.
- A Svelte `svelte-ignore` comment is allowed only for a file listed in `tests/a11y/svelte-ignores.ts`, with the count
  and a reason. `tests/unit/a11y-static.test.ts` fails on any other, and on a stale entry.

## Adding a route

The browser gate derives its page list from `src/routes/**/+page.svelte`. A new static page is audited with
no further work. Then:

1. A page that needs data (`/shop/[slug]`): add a sample URL to `DYNAMIC_SAMPLES` in `tests/a11y/routes.ts`
   and the data it needs to `tests/a11y/seed.ts`.
2. A page the gate cannot visit: add it to `A11Y_EXCLUDED` with a real reason.
3. A public page: also add it to `SITEMAP_ROUTES` (or `SITEMAP_EXCLUDED_ROUTES`) in
   `src/lib/agent-discovery.ts`, as before.

`tests/unit/a11y-route-coverage.test.ts` fails if a route is in none of these, if a list names a route that
is gone, and if a sitemap page is not audited.

## What the code does for WCAG 2.2

| Criterion                 | How                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| 1.4.3, 1.4.11 contrast    | Tokens in `src/app.css`, validated per theme by `validate:contrast`; axe in both themes      |
| 1.4.10 reflow             | No horizontal scroll at 320 px (`accessibility-states.test.ts`)                              |
| 1.4.12 text spacing       | The WCAG override stylesheet is injected and no text is clipped                              |
| 2.3.3 / reduced motion    | One global `prefers-reduced-motion` block in `src/app.css` stops animation and smooth scroll |
| 2.4.1 bypass blocks       | Skip link, one `<main id="main">`                                                            |
| 2.4.2 page titles         | `SharingMeta` sets a unique `<title>` per route (checked in the gate)                        |
| 2.4.7, 2.4.11 focus       | `:focus-visible` ring; `scroll-padding-top` keeps focus out from under the sticky header     |
| 2.5.8 target size (24x24) | Icon buttons and controls have a 24 px minimum (`accessibility-states.test.ts`)              |
| 3.3.1, 3.3.3 errors       | Fields carry `aria-invalid` and `aria-describedby`; messages are in live regions             |
| 4.1.3 status messages     | `Toaster` is a live region; dialogs trap focus, close on Escape and restore focus            |
| 1.1.1 images              | CMS image fields require alt text, or a decorative flag                                      |
| forced colours            | Controls keep a border and the focus ring under `forced-colors: active`                      |

## Manual checklist

Run it before a release and after any change to layout, navigation, forms, dialogs or colour. Record the
date and the person in the pull request.

1. **Keyboard only.** Unplug the mouse. Tab through the home page, a form, the shop, and the admin. Every
   control is reachable, in a sensible order, with a visible focus ring. Nothing traps focus. Escape closes
   dialogs and menus and returns focus to the control that opened them.
2. **Screen reader.** NVDA with Firefox or Chrome on Windows, VoiceOver with Safari on macOS or iOS. Read a
   page by headings, then by landmarks. Fill in a form with a mistake in it: the error is announced and
   points to the field. A toast is announced without moving focus.
3. **Zoom.** Browser zoom to 200% and to 400%: no content is lost, no horizontal scroll, nothing overlaps.
4. **Forced colours.** Windows High Contrast, or Chrome DevTools "Emulate forced-colors". Every button,
   field and focus ring is still visible.
5. **Reduced motion.** Turn on the OS setting. Nothing slides, spins, or parallax-scrolls.
6. **Text size and spacing.** Raise the browser's default font size. Apply a text-spacing bookmarklet.
7. **Content.** New images have meaningful alt text. Link text makes sense out of context. Video has
   captions. Colour is never the only signal.

## Known limits of automation

axe cannot judge whether alt text is a good description, whether the reading order makes sense, whether
a label is clear, whether captions are accurate, whether a custom widget behaves as its role promises,
or whether instructions rely on shape, size or sound. It cannot see a screen-reader experience at all. Colour contrast over images and gradients is
reported as "needs review", not as a failure. Third-party embeds are outside the page's control.
Those are what the manual checklist is for.

## CI

`.github/workflows/ci.yml` runs the unit layer inside the coverage run (`bun run test:coverage` includes
it) and the rendered gate inside the E2E job (`bun run test:e2e` runs every file in `tests/e2e/`), on
the Playwright browser that job already installs.
