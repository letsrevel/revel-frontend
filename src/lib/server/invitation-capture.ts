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
