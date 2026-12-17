import type { Cookies } from '@sveltejs/kit';
import { getAuthCookieOptions } from '$lib/utils/cookies';
import { safeReturnUrl } from '$lib/utils/safe-redirect';

/** httpOnly cookies that `hooks.server.ts` fills from `?ot=` / `?et=` on invitation pages. */
export const PENDING_ORG_TOKEN_COOKIE = 'pending_org_token';
export const PENDING_EVENT_TOKEN_COOKIE = 'pending_event_token';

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
 * - event invitation: the same with `/join/event/{token}`, unless `target`
 *   already carries the same `?et=`; the event page offers its own claim.
 *
 * The cookie that leads to a join page is deleted, so the prompt shows once
 * per sign-in. "Not now" may lead back to a page that carries the token (an
 * `/org/{slug}?ot=` link keeps `?ot=`, which a private organization needs to
 * be visible), and that page stores it again, so the next sign-in asks again
 * while the link is live. The organization invitation goes first; a pending
 * event cookie is kept for the next sign-in or for the event page's own claim
 * button.
 *
 * @param cookies - SvelteKit cookies object
 * @param target - A same-origin path (already passed through safeReturnUrl)
 * @returns The redirect target
 */
export function pendingInvitationTarget(cookies: Cookies, target: string): string {
	const orgToken = cookies.get(PENDING_ORG_TOKEN_COOKIE);
	if (orgToken) {
		cookies.delete(PENDING_ORG_TOKEN_COOKIE, getAuthCookieOptions());
		// Always the join page, even from `/org/{slug}?ot=`: the org page offers
		// no claim for a staff invitation, or to someone who is already a member.
		return joinTarget('org', orgToken, target);
	}

	const eventToken = cookies.get(PENDING_EVENT_TOKEN_COOKIE);
	if (eventToken && !carriesToken(target, 'et', eventToken)) {
		cookies.delete(PENDING_EVENT_TOKEN_COOKIE, getAuthCookieOptions());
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
 * Whether `target`'s query string has `key=value`. Reads the raw query only;
 * never re-parses the path with `new URL()` (see return-url-no-reparse).
 */
function carriesToken(target: string, key: string, value: string): boolean {
	const hashAt = target.indexOf('#');
	const beforeHash = hashAt === -1 ? target : target.slice(0, hashAt);
	const queryAt = beforeHash.indexOf('?');
	if (queryAt === -1) return false;
	return beforeHash
		.slice(queryAt + 1)
		.split('&')
		.some((pair) => isQueryPair(pair, key, value));
}

function decodeQueryPart(part: string): string {
	try {
		return decodeURIComponent(part.replace(/\+/g, ' '));
	} catch {
		return part;
	}
}

function isQueryPair(pair: string, key: string, value: string): boolean {
	const eq = pair.indexOf('=');
	if (eq === -1) return false;
	return (
		decodeQueryPart(pair.slice(0, eq)) === key && decodeQueryPart(pair.slice(eq + 1)) === value
	);
}
