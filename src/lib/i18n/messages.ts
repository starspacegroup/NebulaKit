/**
 * The message catalogue: every user-facing string that has moved off a
 * component and onto a key. English only for now. There is no locale routing
 * and no negotiation here; see issue #12 for the later slices.
 *
 * Keep this file dependency-free and in `.ts`, so the 95% coverage floor
 * measures it (`.svelte` files are excluded from coverage).
 */
export const en = {
	'nav.pretendBadge': 'PRETEND',
	'nav.pretendSession': 'Pretend login session',
	'nav.openCommandPalette': 'Open command palette,',
	'nav.main': 'Main',
	'nav.toggleMenu': 'Toggle menu',
	'nav.closeMenu': 'Close menu',
	'nav.searchAndCommands': 'Search & commands',
	'nav.admin': 'Admin',
	'nav.profile': 'Profile',
	'nav.logout': 'Logout',
	'nav.signIn': 'Sign In',
	'nav.userMenu': 'User menu'
} as const;

/** Every key the catalogue defines. A misspelt key fails type-checking. */
export type MessageKey = keyof typeof en;

/** The locale every lookup falls back to. */
export const DEFAULT_LOCALE = 'en';

/** A catalogue for one locale. It may hold only some of the keys. */
export type Catalogue = Partial<Record<MessageKey, string>>;

/** Catalogues by locale code. Only English exists today. */
export const catalogues: Readonly<Record<string, Catalogue>> = { [DEFAULT_LOCALE]: en };

/**
 * Pure lookup. Use the text for `locale` when it has the key. Otherwise use
 * the English text. An unknown locale gives the English text.
 */
export function lookup(
	table: Readonly<Record<string, Catalogue>>,
	key: MessageKey,
	locale: string = DEFAULT_LOCALE
): string {
	return table[locale]?.[key] ?? en[key];
}

/**
 * Look up a message by key. Components call this instead of holding string
 * literals, so the locale layer has one place to change.
 */
export function t(key: MessageKey, locale: string = DEFAULT_LOCALE): string {
	return lookup(catalogues, key, locale);
}
