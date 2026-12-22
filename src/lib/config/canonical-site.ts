import { env } from '$env/dynamic/public';

/**
 * The canonical site: the one instance whose marketing pages (home and landing
 * pages) search engines should index (#1359). Every Revel instance ships those
 * pages, so without this a self-hosted copy competes with the original.
 *
 * PUBLIC_CANONICAL_ORIGIN is read at RUNTIME (one prebuilt image serves every
 * instance) and defaults to letsrevel.io, so self-hosters need no configuration.
 * An operator with their own marketing pages sets it to their own origin.
 */
export const DEFAULT_CANONICAL_ORIGIN = 'https://letsrevel.io';

/**
 * `localhost`, an IPv6 address or a dotted name. `new URL` also accepts what typos turn
 * into: "https//a.org" gives the host "https", "https://a.org,https://b.org" gives "a.org,https".
 */
const HOSTNAME_RE = /^(localhost|\[.+\]|[a-z0-9_-]+(\.[a-z0-9_-]+)+)$/;

/** Origin from the setting. A bare host means https; empty or invalid means the default. */
export function parseCanonicalOrigin(value: string | undefined): string {
	const raw = value?.trim();
	if (!raw) return DEFAULT_CANONICAL_ORIGIN;
	try {
		const url = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`);
		return HOSTNAME_RE.test(url.hostname) ? url.origin : DEFAULT_CANONICAL_ORIGIN;
	} catch {
		return DEFAULT_CANONICAL_ORIGIN;
	}
}

function siteHost(url: URL): string {
	return url.hostname.replace(/^www\./, '');
}

/**
 * Whether `url` is on the canonical site. Compares hostnames only: a scheme, port
 * or `www.` difference (for example a proxy that does not forward the scheme) must
 * never make the canonical site treat itself as a copy and empty its own sitemap.
 */
export function isCanonicalSite(url: URL): boolean {
	return siteHost(url) === siteHost(new URL(parseCanonicalOrigin(env.PUBLIC_CANONICAL_ORIGIN)));
}

/** Origin for marketing-page URLs: the request's own on the canonical site, else the canonical one. */
export function marketingOrigin(url: URL): string {
	return isCanonicalSite(url) ? url.origin : parseCanonicalOrigin(env.PUBLIC_CANONICAL_ORIGIN);
}
