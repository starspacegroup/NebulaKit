/**
 * Keep `<meta name="theme-color">` in step with the page theme, so the browser's address bar and
 * the mobile status bar match the page in light and dark. The colour is read from the live
 * `--color-background` token, never hardcoded. The tag is created if the document has none.
 * Returns the colour applied, or '' when the token could not be read (the tag is left alone).
 */
export function syncThemeColor(doc: Document = document): string {
	const root = doc.documentElement;
	const color = (doc.defaultView ?? window)
		.getComputedStyle(root)
		.getPropertyValue('--color-background')
		.trim();
	if (!color) return '';
	let meta = doc.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
	if (!meta) {
		meta = doc.createElement('meta');
		meta.name = 'theme-color';
		doc.head.appendChild(meta);
	}
	meta.content = color;
	return color;
}
