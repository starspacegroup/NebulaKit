/**
 * The canonical URL of a page, decided in one place.
 *
 * The rule: the site's own origin (`site.url`, never the host the request came in on, so a
 * preview host or `www.` points search engines at the real site) plus the page's path. The query
 * string and the fragment are dropped: `?utm_source=x` and `?page=2` do not make a second page.
 * A noindex page has no canonical, since the two signals contradict each other.
 *
 * Pure: no `$app`, no DOM. `SharingMeta.svelte` is the only caller that emits the tags.
 */
import { site } from '$lib/site.config';

export interface CanonicalInput {
	/** Path of the page being rendered, e.g. `/blog/hello?utm=x`. */
	path: string;
	/** An explicit canonical from the call site; an absolute http(s) URL wins over the default. */
	url?: string | null;
	/** True for a page that asks not to be indexed. */
	noindex?: boolean;
}

/** The canonical URL, or '' when the page should not carry one. */
export function canonicalUrl(input: CanonicalInput): string {
	if (input.noindex) return '';
	const explicit = (input.url ?? '').trim();
	if (/^https?:\/\//i.test(explicit)) return explicit;
	let path = (input.path || '/').split(/[?#]/)[0] || '/';
	if (!path.startsWith('/')) path = `/${path}`;
	// `//evil.example` would read as a protocol-relative URL once joined to the origin.
	path = path.replace(/^\/{2,}/, '/');
	return path === '/' ? `${site.url}/` : `${site.url}${path}`;
}
