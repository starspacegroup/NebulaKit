/**
 * True while an input method (Japanese, Chinese, Korean, dead keys…) is composing text.
 * Enter then confirms the candidate; it must not submit a form, pick a list item, or add a tag.
 * Safari fires `keydown` after `compositionend` with `keyCode` 229 and `isComposing` false, so
 * both signals are checked. Call it first in every keydown handler that acts on Enter.
 */
export function isImeComposing(event: { isComposing?: boolean; keyCode?: number }): boolean {
	return event.isComposing === true || event.keyCode === 229;
}
