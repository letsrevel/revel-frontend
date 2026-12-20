import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Hand the current access token from the httpOnly `access_token` cookie to the
 * authenticated client so it can populate its in-memory auth store.
 *
 * Why this exists
 * ---------------
 * The access token is deliberately NOT serialized into the SSR HTML (see
 * +layout.server.ts). When the access cookie is valid, the root layout
 * bootstraps its in-memory store from this endpoint instead of from
 * `/api/auth/refresh`, so a cold page load does not rotate the refresh token.
 * Every rotation blacklists the previous refresh token; a rotation cut off
 * mid-flight (iOS suspending Safari, for example) left the browser with only
 * the blacklisted token and signed the user out. The store's timer renews the
 * token shortly before it expires instead.
 *
 * It is also the only bootstrap path for IMPERSONATION sessions: they are
 * issued with an access cookie and NO refresh cookie
 * (impersonate/+page.server.ts), so `/api/auth/refresh` 401s for them.
 *
 * Security: the token is returned in a JSON body (never in the document) —
 * identical exposure to `/api/auth/refresh`'s response. The endpoint is
 * same-origin; a cross-origin page can trigger the request with the cookie but
 * cannot read the response (CORS), so it cannot exfiltrate the token. The
 * backend validates the token on use, so a stale/expired cookie just leads to
 * the normal 401 → refresh/logout path.
 */
export const GET: RequestHandler = async ({ cookies, url }) => {
	const accessToken = cookies.get('access_token');

	if (!accessToken) {
		throw error(401, 'No access token cookie');
	}

	// A regular (renewable) session adopts its access cookie only while the
	// refresh cookie is still there. Without it, the client falls back to a
	// refresh, which fails and signs the tab out as before: a custom-domain
	// session whose session-only refresh cookie went with the browser close, or
	// a regular tab whose cookies another tab replaced with an impersonation.
	if (url.searchParams.get('renewable') === '1' && !cookies.get('refresh_token')) {
		throw error(401, 'No refresh token cookie');
	}

	// Never let an intermediary (proxy/CDN) cache a bearer-token response and
	// hand it to another client.
	return json({ access: accessToken }, { headers: { 'Cache-Control': 'no-store, private' } });
};
