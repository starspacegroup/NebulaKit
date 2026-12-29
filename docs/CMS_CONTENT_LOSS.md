# CMS content-loss guard

Origin: davis9001.dev lost two hand-built chart figures when TipTap flattened `<svg>`, `<figure>`
and `<table>` into prose on save; the save reported success and the post kept a plausible length.

Two layers:

1. `src/lib/cms/richtext-preserved-block-extension.ts`: an atom node that keeps those three tags
   verbatim (sanitized on the way in, as on the write path). In the editor they show behind a dashed
   outline and are changed in the HTML view.
2. `src/lib/cms/content-loss.ts`: `PUT /api/cms/[type]/[id]` compares guarded elements (svg, figure,
   figcaption, table, Svelte embed) in each richtext field present in both the stored and incoming
   payload. If any count fell it answers `409` and writes nothing, unless the body carries
   `allowContentLoss: true`. `CmsItemEditor` turns the 409 into a "Save anyway" confirm dialog; the
   flag is recorded in the audit row. Images, headings, lists and paragraphs are not guarded, so
   ordinary editing never trips it. A field missing from the payload is a partial update, not a loss.

Tests: `tests/unit/cms-content-loss.test.ts` (property tests on the detector, the route, an editor
round trip). Not covered: the create route (nothing stored to lose) and a Playwright run of the dialog.
