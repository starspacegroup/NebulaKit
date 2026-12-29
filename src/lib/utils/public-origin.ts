/**
 * The origin a visitor used. Behind a tunnel or proxy the Worker or dev server can see plain http,
 * so `url.origin` says `http://` for a page the visitor loaded over https, and an OAuth
 * `redirect_uri` built from it never matches the one registered with the provider.
 *
 * Only an upgrade is ever applied: `x-forwarded-proto: https` turns an `http:` request URL into
 * `https:`. Any other value, or a header on an already-https URL, changes nothing, so a header
 * can never downgrade a secure origin. The host is always the one on the request URL.
 */
export function publicOrigin(url: URL, headers?: Pick<Headers, 'get'> | null): string {
	const forwarded = headers?.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
	if (forwarded === 'https' && url.protocol === 'http:') return `https://${url.host}`;
	return url.origin;
}
