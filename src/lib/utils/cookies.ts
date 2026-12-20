/**
 * Cookie utility functions for server-side cookie management
 */

import { dev } from '$app/environment';

/**
 * Get cookie options for authentication tokens
 *
 * IMPORTANT: In production with HTTPS, cookies MUST use secure: true
 * Otherwise browsers may not persist httpOnly cookies correctly.
 *
 * The `dev` flag from $app/environment is true in development mode (npm run dev)
 * and false in production builds.
 *
 * @param maxAge - The maximum age in seconds, or undefined for session cookies
 */
export function getAuthCookieOptions(maxAge?: number) {
	const options: {
		path: string;
		httpOnly: boolean;
		secure: boolean;
		sameSite: 'lax';
		maxAge?: number;
	} = {
		path: '/',
		httpOnly: true,
		secure: !dev, // true in production, false in development
		sameSite: 'lax' as const
	};

	// Only set maxAge if provided - omitting it creates a session cookie
	// that expires when the browser is closed
	if (maxAge !== undefined) {
		options.maxAge = maxAge;
	}

	return options;
}

/**
 * Cookie options for client-readable (non-httpOnly) cookies.
 * Same as {@link getAuthCookieOptions} except JS may read it.
 */
export function getClientCookieOptions(maxAge?: number) {
	return {
		...getAuthCookieOptions(maxAge),
		httpOnly: false
	};
}

/**
 * Access token cookie options (always a 1 hour lifetime). The persistence
 * choice affects the refresh token only.
 */
export function getAccessTokenCookieOptions() {
	return getAuthCookieOptions(60 * 60); // 1 hour
}

/**
 * How long the browser keeps the refresh cookie:
 * - `persistent`: "remember me" was ticked. 30 days.
 * - `bounded`: "remember me" was NOT ticked. 24 hours. The 24 hours slide,
 *   because every token rotation sets the cookie again.
 * - `session`: no maxAge. The browser drops the cookie when it closes (always
 *   the case on tenant hosts).
 */
export type SessionPersistence = 'persistent' | 'bounded' | 'session';

const PERSISTENCE_MAX_AGE: Record<SessionPersistence, number | undefined> = {
	persistent: 60 * 60 * 24 * 30, // 30 days, the backend token lifetime
	bounded: 60 * 60 * 24, // 24 hours, sliding
	session: undefined
};

/**
 * Refresh token cookie options
 * @param persistence - See {@link SessionPersistence}.
 */
export function getRefreshTokenCookieOptions(persistence: SessionPersistence = 'persistent') {
	return getAuthCookieOptions(PERSISTENCE_MAX_AGE[persistence]);
}

/**
 * "Remember me" preference cookie options
 * This cookie stores the user's "remember me" preference so we can honor it
 * during token refresh operations. It lives as long as the refresh cookie.
 *
 * @param persistence - See {@link SessionPersistence}.
 */
export function getRememberMeCookieOptions(persistence: SessionPersistence) {
	const maxAge = PERSISTENCE_MAX_AGE[persistence];
	return {
		path: '/',
		httpOnly: false, // Can be read by client if needed
		secure: !dev,
		sameSite: 'lax' as const,
		...(maxAge !== undefined ? { maxAge } : {})
	};
}
