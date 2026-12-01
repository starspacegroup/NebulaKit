import { afterEach, describe, expect, it, vi } from 'vitest';
import { displayName } from '../../src/lib/i18n/display-names';

describe('displayName', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('names languages and regions in English by default', () => {
		expect(displayName('language', 'fr')).toBe('French');
		expect(displayName('region', 'DE')).toBe('Germany');
	});

	it('names them in the requested locale', () => {
		expect(displayName('language', 'fr', 'es')).toBe('francés');
		expect(displayName('region', 'DE', 'fr')).toBe('Allemagne');
	});

	it('returns the code when it is invalid', () => {
		expect(displayName('region', 'not a region')).toBe('not a region');
	});

	it('returns the code when the locale is invalid', () => {
		expect(displayName('language', 'fr', 'not a locale!')).toBe('fr');
	});

	it('returns the code when Intl.DisplayNames is missing', () => {
		vi.stubGlobal('Intl', {});
		expect(displayName('language', 'fr')).toBe('fr');
	});
});
