import type { Cookies } from '@sveltejs/kit';
import { getAuthCookieOptions } from '$lib/utils/cookies';
import { safeReturnUrl } from '$lib/utils/safe-redirect';

/** httpOnly cookies that `hooks.server.ts` fills from `?ot=` / `?et=` on invitation pages. */
export const PENDING_ORG_TOKEN_COOKIE = 'pending_org_token';
export const PENDING_EVENT_TOKEN_COOKIE = 'pending_event_token';

/** The event invitation token of a request: the link first, then the cookie the hooks captured. */
export function eventTokenFrom(url: URL, cookies: Pick<Cookies, 'get'>): string | null {
	// `||`, not `??`: a bare `?et=` must not hide the cookie.
	return url.searchParams.get('et') || cookies.get(PENDING_EVENT_TOKEN_COOKIE) || null;
}

/**
 * Where a freshly signed-in user goes when an invitation link is pending.
 *
 * An invitation is never claimed at sign-in: joining an organization (maybe
 * as staff) or accepting an event invitation always needs a click by the
 * invited user on the confirmation page. So, after any sign-in:
 *
 * - organization invitation: the user goes to `/join/org/{token}` with
 *   `returnUrl=<target>`, so "Not now" leads back to where they were. Only the
 *   join page offers staff invitations, so this holds even when `target` is
 *   the org page carrying the same `?ot=`.
 * - event invitation: the same with `/join/event/{token}`, also when `target`
 *   is the event page carrying the same `?et=`.
 *
 * The cookies stay: an interrupted redirect (a closed tab, a dropped
 * connection) must not lose the invitation. The join page deletes the cookie
 * of its own token when it renders, so the prompt shows once per sign-in.
 * "Not now" may lead back to a page that carries the token (an `/org/{slug}?ot=`
 * link keeps `?ot=`, which a private organization needs to be visible), and
 * that page stores it again, so the next sign-in asks again while the link is
 * live. The organization invitation goes first; a pending event cookie is kept
 * for the next sign-in or for the event page's own claim button.
 *
 * A target that already is a join page wins: the user signed in for that
 * invitation, so it comes first. The pending cookies stay for the next sign-in.
 *
 * @param cookies - SvelteKit cookies object
 * @param target - A same-origin path (already passed through safeReturnUrl)
 * @returns The redirect target
 */
export function pendingInvitationTarget(cookies: Cookies, target: string): string {
	if (target.startsWith('/join/org/') || target.startsWith('/join/event/')) return target;

	const orgToken = cookies.get(PENDING_ORG_TOKEN_COOKIE);
	if (orgToken) {
		// Always the join page, even from `/org/{slug}?ot=`: the org page offers
		// no claim for a staff invitation, or to someone who is already a member.
		return joinTarget('org', orgToken, target);
	}

	const eventToken = cookies.get(PENDING_EVENT_TOKEN_COOKIE);
	if (eventToken) {
		return joinTarget('event', eventToken, target);
	}

	return target;
}

function joinTarget(kind: 'org' | 'event', token: string, returnUrl: string): string {
	return safeReturnUrl(
		`/join/${kind}/${encodeURIComponent(token)}?returnUrl=${encodeURIComponent(returnUrl)}`
	);
}

/**
 * Delete a pending invitation cookie once its join page is rendered or left
 * by redirect. Only the cookie of the same token goes; another token stays.
 * Same attributes as when the cookie was set.
 */
export function forgetPendingToken(
	cookies: Cookies,
	name: typeof PENDING_ORG_TOKEN_COOKIE | typeof PENDING_EVENT_TOKEN_COOKIE,
	tokenId: string
): void {
	if (cookies.get(name) === tokenId) cookies.delete(name, getAuthCookieOptions());
}
