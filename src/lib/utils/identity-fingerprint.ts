import { decodeToken } from '$lib/stores/jwt';
import { getImpersonationInfo } from '$lib/utils/impersonation';

/**
 * A non-sensitive, stable-per-identity hash: the user id plus the impersonation
 * markers, NOT the rotating token. The server sends it with the layout data
 * (raw ids never reach the SSR HTML), and the root layout compares it across
 * loads to detect a server-side session SWAP. The browser computes the same value
 * from its in-memory token (#1500), so the formula lives here, once.
 */
export async function identityFingerprint(
	userId: string,
	impersonation: { isImpersonated: boolean; impersonatedById?: string | null }
): Promise<string> {
	const source = `${userId}:${impersonation.isImpersonated ? '1' : '0'}:${impersonation.impersonatedById ?? ''}`;
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
		.join('')
		.slice(0, 16);
}

/** The user id an access token carries (`user_id`, else `sub`), or null. */
export function tokenUserId(token: string): string | null {
	const claims = decodeToken(token) as { user_id?: unknown; sub?: unknown } | null;
	const id = claims?.user_id || claims?.sub;
	return typeof id === 'string' && id ? id : null;
}

/** The fingerprint of the identity in an access token, or null when it has none. */
export async function tokenFingerprint(token: string): Promise<string | null> {
	const id = tokenUserId(token);
	return id ? identityFingerprint(id, getImpersonationInfo(token)) : null;
}
