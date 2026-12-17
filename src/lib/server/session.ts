import type { Cookies } from '@sveltejs/kit';
import {
	getAccessTokenCookieOptions,
	getRefreshTokenCookieOptions,
	getRememberMeCookieOptions
} from '$lib/utils/cookies';

/**
 * Whether the session may outlive the browser. On a tenant (custom-domain)
 * host it never may: the org owner controls that domain's DNS and could
 * repoint it to receive the host-only refresh cookie of returning visitors,
 * so the refresh cookie stays session-only whatever "remember me" says.
 */
export function sessionRememberMe(rememberMe: boolean, locals: { tenant?: unknown }): boolean {
	return rememberMe && !locals.tenant;
}

export interface SessionTokens {
	access: string;
	refresh: string;
}

/**
 * Turn a fresh access/refresh pair into a logged-in browser session: set the
 * three auth cookies. Pending invitations are NOT claimed here: the caller
 * passes its redirect target through `pendingInvitationTarget`, which sends
 * the user to the invitation's confirmation page instead.
 *
 * The redirect stays at the call site — the login actions redirect to the
 * page's `?returnUrl`, the OIDC callback to the exchange response's
 * `return_url` (both through `safeReturnUrl`).
 */
export function establishSession(
	cookies: Cookies,
	tokens: SessionTokens,
	rememberMe: boolean
): void {
	cookies.set('access_token', tokens.access, getAccessTokenCookieOptions(rememberMe));
	cookies.set('refresh_token', tokens.refresh, getRefreshTokenCookieOptions(rememberMe));
	cookies.set('remember_me', rememberMe ? 'true' : 'false', getRememberMeCookieOptions(rememberMe));
}
