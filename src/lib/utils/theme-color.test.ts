import { afterEach, describe, expect, it } from 'vitest';
import { syncThemeColor } from './theme-color';

afterEach(() => {
	document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
	document.documentElement.removeAttribute('style');
});

describe('syncThemeColor', () => {
	it('copies --color-background into the meta tag, creating it when missing', () => {
		document.documentElement.style.setProperty('--color-background', '#123456');
		expect(syncThemeColor()).toBe('#123456');
		const metas = document.head.querySelectorAll('meta[name="theme-color"]');
		expect(metas).toHaveLength(1);
		expect((metas[0] as HTMLMetaElement).content).toBe('#123456');
	});

	it('follows the theme and reuses the same tag', () => {
		document.documentElement.style.setProperty('--color-background', '#ffffff');
		syncThemeColor();
		document.documentElement.style.setProperty('--color-background', '#0a0a0a');
		expect(syncThemeColor()).toBe('#0a0a0a');
		expect(document.head.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1);
	});

	it('leaves the tag alone when the token is unreadable', () => {
		expect(syncThemeColor()).toBe('');
		expect(document.head.querySelector('meta[name="theme-color"]')).toBeNull();
	});
});
