import type { Handle } from '@sveltejs/kit';

/**
 * Documents default to `private, no-cache` when no route claimed otherwise.
 *
 * Without an explicit Cache-Control, browsers apply HEURISTIC caching to SSR
 * HTML — iOS Safari in particular restores such documents across deploys, and
 * the stale document then references hashed assets the new deploy no longer
 * ships: the page renders unstyled until a manual reload (with Safari offering
 * to "reduce privacy protections" over it). `no-cache` still allows storing
 * but forces revalidation, so every deploy is picked up on the next view.
 *
 * Only-if-absent on purpose: feeds, sitemaps, oembed and the /embed shell set
 * their own public caching, and the Caddy vhosts use the same only-if-absent
 * operator (`?Cache-Control`) so the two layers never fight.
 */
/**
 * Pages that read a sign-in token from their own URL in the browser (`ssr = false`, so no
 * load function can set headers on the document). The document is never stored, and its
 * own subresource requests carry no Referer, before the page strips the token (#1478).
 */
const TOKEN_DOCUMENT_PATHS = new Set(['/auth/oidc/confirm']);

export const handleDocumentCacheControl: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	if (TOKEN_DOCUMENT_PATHS.has(event.url.pathname)) {
		response.headers.set('cache-control', 'no-store');
		response.headers.set('referrer-policy', 'no-referrer');
		return response;
	}
	if (
		response.headers.get('content-type')?.includes('text/html') &&
		!response.headers.has('cache-control')
	) {
		response.headers.set('cache-control', 'private, no-cache');
	}
	return response;
};
