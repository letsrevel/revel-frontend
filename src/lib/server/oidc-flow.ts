import type { Cookies } from '@sveltejs/kit';
import { dev } from '$app/environment';

/**
 * `oidc_flow`: set by `/auth/oidc/start/[provider]` for a same-origin start,
 * read and cleared (single use) by `/auth/callback`. It says "a sign-in was
 * started from this site, in this browser, recently"; without it the callback
 * asks the user to confirm. Path `/auth`, so only those routes see it.
 */
export const OIDC_FLOW_COOKIE = 'oidc_flow';

const FLOW_COOKIE_ATTRIBUTES = {
	httpOnly: true,
	secure: !dev,
	sameSite: 'lax',
	path: '/auth'
} as const;

/** About ten minutes: enough for a sign-in at the provider, short for a stale one. */
const FLOW_COOKIE_MAX_AGE = 600;

export function setOidcFlow(cookies: Cookies): void {
	cookies.set(OIDC_FLOW_COOKIE, crypto.randomUUID(), {
		...FLOW_COOKIE_ATTRIBUTES,
		maxAge: FLOW_COOKIE_MAX_AGE
	});
}

export function clearOidcFlow(cookies: Cookies): void {
	cookies.delete(OIDC_FLOW_COOKIE, { ...FLOW_COOKIE_ATTRIBUTES });
}

/**
 * A cancelled or failed provider sign-in comes back as `/login?error=oidc_*`.
 * Clear the flow cookie then, so a stale one cannot make a later callback
 * link sign in without the confirm step.
 */
export function clearOidcFlowAfterLoginError(cookies: Cookies, url: URL): void {
	if (url.searchParams.get('error')?.startsWith('oidc')) clearOidcFlow(cookies);
}
