import { error, redirect } from '@sveltejs/kit';
import { API_BASE_URL } from '$lib/config/api';
import { startOidcBinding } from '$lib/server/oidc-binding';
import { setOidcFlow } from '$lib/server/oidc-flow';
import type { RequestHandler } from './$types';

const PROVIDER_RE = /^[a-z0-9_-]{1,64}$/i;
const FORWARDED_PARAMS = ['return_url', 'return_host'] as const;

/**
 * Start of the OIDC sign-in. Before sending the browser to the backend, set a
 * short-lived httpOnly `oidc_flow` cookie. `/auth/callback` redeems its token
 * at once only when this cookie is present; otherwise it asks the user to
 * confirm. The cookie says "a sign-in was started from this site, in this
 * browser, recently": it is set only for a same-origin request (our own SSO
 * button), never for a navigation another site started. It does not tie the
 * cookie to one specific hand-off token.
 *
 * Every valid start also sets the browser-binding cookie (see `oidc-binding.ts`)
 * and adds `binding_hash`, the SHA-256 hash of its secret, to the backend start
 * URL. This holds for a start that is not same-origin too. The secret itself
 * never leaves the cookie.
 */
export const GET: RequestHandler = async ({ params, url, request, cookies, setHeaders }) => {
	const provider = params.provider;
	if (!PROVIDER_RE.test(provider)) throw error(404, 'Not found');

	const bindingHash = await startOidcBinding(cookies);

	// Fail closed: a cross-site, typed or header-less start gets no cookie, so its
	// callback shows the confirm step instead of signing in at once.
	if (request.headers.get('sec-fetch-site') === 'same-origin') {
		setOidcFlow(cookies);
	}
	setHeaders({ 'Cache-Control': 'no-store' });

	const target = new URL(`${API_BASE_URL}/api/auth/oidc/${encodeURIComponent(provider)}/start`);
	for (const key of FORWARDED_PARAMS) {
		const value = url.searchParams.get(key);
		if (value) target.searchParams.set(key, value);
	}
	target.searchParams.set('binding_hash', bindingHash);
	throw redirect(302, target.toString());
};
