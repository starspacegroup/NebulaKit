/**
 * The address of a file in static/, with its content hash: `/favicon.svg?v=1a2b3c4d5e`
 * (docs/CACHING.md). Use it wherever such a file is named. A file that does not exist throws.
 */
import versions from '$asset-versions';

export function withVersion(path: string, map: Readonly<Record<string, string>>): string {
	if (!Object.hasOwn(map, path)) throw new Error(`Unknown static file: ${path}`);
	return `${encodeURI(path)}?v=${map[path]}`;
}

export const asset = (path: string): string => withVersion(path, versions);

/** For an address that comes from data (a setting, a CMS field): anything else passes through. */
export const assetIfStatic = (url: string): string =>
	Object.hasOwn(versions, url) ? asset(url) : url;
