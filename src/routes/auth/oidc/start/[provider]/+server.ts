import { error, redirect } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { API_BASE_URL } from '$lib/config/api';
import type { RequestHandler } from './$types';

const PROVIDER_RE = /^[a-z0-9_-]{1,64}$/i;
const FORWARDED_PARAMS = ['return_url', 'return_host'] as const;

/**
 * Start of the platform OIDC sign-in. Before sending the browser to the
 * backend, set a short-lived httpOnly `oidc_flow` cookie. The `/auth/callback`
 * hand-off redeems its token only when this cookie is present, so a callback
 * link crafted by someone else cannot sign the visitor into the wrong account:
 * the cookie binds the hand-off to the browser that started the flow.
 */
export const GET: RequestHandler = ({ params, url, cookies, setHeaders }) => {
	const provider = params.provider;
	if (!PROVIDER_RE.test(provider)) throw error(404, 'Not found');

	cookies.set('oidc_flow', crypto.randomUUID(), {
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax',
		path: '/auth',
		maxAge: 600
	});
	setHeaders({ 'Cache-Control': 'no-store' });

	const target = new URL(`${API_BASE_URL}/api/auth/oidc/${encodeURIComponent(provider)}/start`);
	for (const key of FORWARDED_PARAMS) {
		const value = url.searchParams.get(key);
		if (value) target.searchParams.set(key, value);
	}
	throw redirect(302, target.toString());
};
