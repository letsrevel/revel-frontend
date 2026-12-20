import type { Cookies } from '@sveltejs/kit';
import {
	type SessionPersistence,
	getAccessTokenCookieOptions,
	getRefreshTokenCookieOptions,
	getRememberMeCookieOptions
} from '$lib/utils/cookies';

export type { SessionPersistence };

/**
 * How long the refresh cookie lives. On a tenant (custom-domain) host it is
 * always `session`: the org owner controls that domain's DNS and could
 * repoint it to receive the host-only refresh cookie of returning visitors,
 * so the cookie never outlives the browser, whatever "remember me" says.
 * Elsewhere "remember me" gives `persistent` (30 days) and no "remember me"
 * gives `bounded` (24 hours, sliding).
 */
export function sessionPersistence(
	rememberMe: boolean,
	locals: { tenant?: unknown }
): SessionPersistence {
	if (locals.tenant) return 'session';
	return rememberMe ? 'persistent' : 'bounded';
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
	persistence: SessionPersistence
): void {
	cookies.set('access_token', tokens.access, getAccessTokenCookieOptions());
	cookies.set('refresh_token', tokens.refresh, getRefreshTokenCookieOptions(persistence));
	cookies.set(
		'remember_me',
		persistence === 'persistent' ? 'true' : 'false',
		getRememberMeCookieOptions(persistence)
	);
}
