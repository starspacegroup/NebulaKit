import { DEFAULT_LOCALE } from './messages';

/**
 * Language and country names in a chosen locale, through `Intl.DisplayNames`.
 * Pages call this instead of building `Intl.DisplayNames(['en'], …)` themselves,
 * so the locale is one argument and not a literal in each component.
 * Keep this file in `.ts`, so the 95% coverage floor measures it.
 */
export type DisplayNameType = 'language' | 'region';

/**
 * The name of `code` (a language tag or an ISO region code) in `locale`.
 * Return `code` itself when `Intl.DisplayNames` is missing, the code is
 * invalid, or the runtime has no name for it.
 */
export function displayName(
	type: DisplayNameType,
	code: string,
	locale: string = DEFAULT_LOCALE
): string {
	if (typeof Intl === 'undefined' || !('DisplayNames' in Intl)) return code;
	try {
		return new Intl.DisplayNames([locale], { type }).of(code) ?? code;
	} catch {
		return code;
	}
}
