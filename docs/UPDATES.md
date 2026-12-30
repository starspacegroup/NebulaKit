# New Versions

An open page keeps running the build it was loaded from. This kit moves it to a new deploy without
losing anything. It is on in every app: `<UpdateWatcher />` is in the root layout.

## Rules

1. A page reloads only at a moment that already changes it: the next page change, or the return to
   a tab that was hidden for 30 seconds or more. Never while someone is looking at it.
2. A page with unsaved work is never reloaded. It shows "A new version is ready" with an
   **Update now** button. The button asks first.
3. Reads can be asked again. Writes are never sent again by themselves.

## How it works

SvelteKit writes a build name into `_app/version.json`. The watcher calls `updated.check()` each
minute while the page is visible, when the page returns, and when the network returns. The build
name is the commit (`CF_PAGES_COMMIT_SHA` or `GITHUB_SHA`), else the build time
(`svelte.config.js`). There is nothing to set on the server. Cloudflare serves the file with `Cache-Control: no-cache`. In
`vite dev` the check always answers "no".

| File                                      | What it holds                                        |
| ----------------------------------------- | ---------------------------------------------------- |
| `src/lib/updates/policy.ts`               | When to reload. Pure, with property tests.           |
| `src/lib/updates/guards.ts`               | Whether a reload would lose something.               |
| `src/lib/updates/updater.ts`              | The rules tied to a page, with everything passed in. |
| `src/lib/updates/chunk.ts`                | A script that will not load: reload once.            |
| `src/lib/updates/retry.ts`                | `fetchRetryingReads`: GET and HEAD retry only.       |
| `src/lib/components/UpdateWatcher.svelte` | The browser and SvelteKit wiring.                    |

## Unsaved work

These hold the update with no code:

- a field the person changed, until it is put back, saved (`form:saved`, sent by `guardedEnhance`),
  reset, or leaves the page;
- an open `<dialog>`, a form being sent, `aria-busy="true"`, playing video or audio.

For anything else, say so:

- in markup: `data-unsaved={dirty}` on an element of the page. Packages use this, because they
  cannot import app code.
- in code: `holdUpdate('key', () => dirty)`, which returns its release, or
  `await holdWhile(upload(file))`.

State that only lives in memory (a drag order, a canvas, a toggle not yet saved) needs one of these.
`data-no-guard` on an element keeps its fields out, for filters and search boxes.

## Deploys

A deploy swaps the Worker at once, and open pages still run the old build for a while. So:

- The API must accept requests from the previous build. Add fields; remove them a deploy later.
- Apply D1 migrations before the deploy, and keep them compatible with the code that is live
  (add first, remove later).
- If an old page asks for a script that the deploy removed, the page is loaded again, once in five
  minutes at most. With unsaved work it offers the update instead.
