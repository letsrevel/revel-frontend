import type { Cookies } from '@sveltejs/kit';
import { dev } from '$app/environment';

/**
 * Per-sign-in browser binding. `/auth/oidc/start/[provider]` makes a random
 * secret, keeps it in this httpOnly cookie and sends only its SHA-256 hash to
 * the backend. `/auth/callback` sends the cookie value back with the hand-off
 * token, so the backend can check that the browser that redeems the token is
 * the browser that started the sign-in. The secret never goes in a URL.
 *
 * Production uses the `__Host-` prefix (Secure, path `/`, no Domain). The `__Host-`
 * prefix needs `Secure`, which plain-http dev cannot set, so dev uses a plain name.
 * Path `/` and no Domain keep the cookie on one host: on a custom domain, start
 * and callback both run on that host and see the same cookie.
 */
export const OIDC_BINDING_COOKIE = dev ? 'oidc_binding' : '__Host-oidc_binding';

const BINDING_COOKIE_ATTRIBUTES = {
	httpOnly: true,
	secure: !dev,
	sameSite: 'lax',
	path: '/'
} as const;

/** 20 minutes: longer than the provider sign-in, short for a stale one. */
const BINDING_COOKIE_MAX_AGE = 1200;

/** 32 random bytes as base64url without padding: 43 ASCII characters. */
function newSecret(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replaceAll('=', '');
}

async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Make a new secret, set it in the binding cookie (this replaces an older one)
 * and return its lowercase-hex SHA-256 hash for the backend start URL.
 */
export async function startOidcBinding(cookies: Cookies): Promise<string> {
	const secret = newSecret();
	cookies.set(OIDC_BINDING_COOKIE, secret, {
		...BINDING_COOKIE_ATTRIBUTES,
		maxAge: BINDING_COOKIE_MAX_AGE
	});
	return sha256Hex(secret);
}

/** The secret of this browser's latest sign-in start, or `null` when it has none. */
export function readOidcBinding(cookies: Cookies): string | null {
	return cookies.get(OIDC_BINDING_COOKIE) || null;
}

// There is no delete helper on purpose. The server sees only the value of the
// request, and a delete could remove the secret of a newer sign-in attempt
// (for example a second tab). The next start overwrites the cookie, and
// `maxAge` removes a stale one.
