/**
 * Validate the handoff URL returned by the OIDC confirm endpoint before the browser
 * navigates to it. The URL must point to the tenant host that the user approved.
 */
export function isSafeHandoffUrl(
	redirectUrl: string,
	expectedHost: string,
	allowHttp: boolean
): boolean {
	let url: URL;
	try {
		url = new URL(redirectUrl);
	} catch {
		return false;
	}
	const protocolOk = url.protocol === 'https:' || (allowHttp && url.protocol === 'http:');
	if (!protocolOk) return false;
	if (url.username || url.password) return false;
	if (url.hostname !== expectedHost.toLowerCase()) return false;
	if (url.pathname !== '/auth/callback') return false;
	return Boolean(url.searchParams.get('token'));
}
