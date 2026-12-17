import type { Handle } from '@sveltejs/kit';
import { getAuthCookieOptions, getClientCookieOptions } from '$lib/utils/cookies';
import { PENDING_EVENT_TOKEN_COOKIE, PENDING_ORG_TOKEN_COOKIE } from '$lib/server/token-claim';

/**
 * Paths where `?ot=` / `?et=` invitation tokens are captured into the pending
 * cookies. Everywhere else the params are ignored, so a crafted link to an
 * unrelated page cannot plant a token. `/` counts only on a tenant host, where
 * it is the organization home page.
 */
const INVITATION_PREFIXES = ['/org/', '/events/', '/join/'];

export function isInvitationCapturePath(pathname: string, isTenantHost: boolean): boolean {
	if (pathname === '/') return isTenantHost;
	return INVITATION_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Token capture hook: stores `?ot=` / `?et=` invitation tokens (on invitation
 * pages only) and the `?ref=` referral code (on every page) in cookies.
 * Signing in never claims the stored invitation: `pendingInvitationTarget`
 * sends the user to its confirmation page.
 */
export const handleTokenCapture: Handle = async ({ event, resolve }) => {
	if (isInvitationCapturePath(event.url.pathname, !!event.locals.tenant)) {
		const week = getAuthCookieOptions(60 * 60 * 24 * 7);
		const orgToken = event.url.searchParams.get('ot');
		if (orgToken) event.cookies.set(PENDING_ORG_TOKEN_COOKIE, orgToken, week);
		const eventToken = event.url.searchParams.get('et');
		if (eventToken) event.cookies.set(PENDING_EVENT_TOKEN_COOKIE, eventToken, week);
	}

	// Referral code (?ref=): a new code always prevails.
	const referralCode = event.url.searchParams.get('ref');
	if (referralCode) {
		event.cookies.set('referral_code', referralCode, getClientCookieOptions(60 * 60 * 24 * 30));
	}

	return resolve(event);
};
