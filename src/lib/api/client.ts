/**
 * Re-export the generated client and SDK
 * The SDK functions handle auth automatically via client configuration
 */
import { client as generatedClient } from './generated/client.gen';
import type { ResolvedRequestOptions } from './generated/client';
import { authStore } from '$lib/stores/auth.svelte';
import {
	RefreshNetworkError,
	responseAfterFailedRefresh,
	sameIdentity
} from '$lib/stores/auth-refresh-retry';
import { API_BASE_URL } from '$lib/config/api';
import { getLocale } from '$lib/paraglide/runtime.js';
import { browser } from '$app/environment';
import { applyServerAcceptEncoding, retryUndecodable } from './encoding';
import { applyGuestHoldHeader, captureGuestHoldToken } from '$lib/utils/guest-hold';

// Configure the client base settings
generatedClient.setConfig({
	baseUrl: API_BASE_URL,
	// Include credentials (cookies) in all requests (for refresh tokens)
	credentials: 'include'
});

// Track if we're currently refreshing the token to prevent multiple simultaneous refresh calls
let isRefreshing = false;
// Queue of requests waiting for token refresh to complete
let failedRequestsQueue: Array<{
	resolve: (value: Response) => void;
	reject: (error: unknown) => void;
	request: Request;
	options: ResolvedRequestOptions;
	/** The call's own 401, the answer when it must not be replayed. */
	response: Response;
}> = [];

/** The access token a request went out with, or null when it had none. */
function sentToken(request: Request): string | null {
	return request.headers.get('Authorization')?.replace(/^Bearer /, '') || null;
}

/**
 * Process all queued requests after token refresh completes
 */
function processQueue(error: unknown | null, token: string | null = null) {
	failedRequestsQueue.forEach((promise) => {
		if (error) {
			promise.reject(error);
		} else {
			// Replay only under the identity the call was sent with (#1496): a call
			// sent without a token, or by another user, keeps its own 401.
			const sent = sentToken(promise.request);
			if (!token || !sent || !sameIdentity(sent, token)) {
				promise.resolve(promise.response);
				return;
			}
			const newRequest = promise.request.clone();
			newRequest.headers.set('Authorization', `Bearer ${token}`);
			fetch(newRequest)
				.then((response) => promise.resolve(response))
				.catch((err) => promise.reject(err));
		}
	});
	failedRequestsQueue = [];
}

// Use request interceptor to inject Authorization header dynamically
// This is necessary because the generated client does not support header functions
generatedClient.interceptors.request.use(async (request, _options) => {
	// Hold the request while the post-load auth bootstrap is pending: firing
	// now would go out WITHOUT an Authorization header and surface spurious
	// "Unauthorized" errors (or empty states) to a logged-in user. No-op for
	// guests and once a token is in memory (see authStore.markBootstrapPending).
	await authStore.waitForAuthReady();

	// Get the current access token from auth store
	const token = authStore.accessToken;

	if (token) {
		request.headers.set('Authorization', `Bearer ${token}`);
	}

	// Guest seat-hold session (#1072): anonymous callers only, listed endpoints
	// only. Custom domains can't use the API-host cookie.
	applyGuestHoldHeader(request, !token);

	// The backend localizes error/validation messages per Accept-Language
	// (BE #724). Without this the browser's OWN language preference decides,
	// which can disagree with the UI language the user picked in the app —
	// send the paraglide locale so backend strings match the interface.
	try {
		request.headers.set('Accept-Language', getLocale());
	} catch {
		// Locale resolution unavailable (early SSR edge) — browser default applies.
	}

	// Server only (browsers forbid setting it): never advertise zstd, Node can't decode it.
	if (!browser) {
		applyServerAcceptEncoding(request);
	}

	return request;
});

// Server only: re-request once uncompressed if an undecodable (zstd) body slips through.
generatedClient.interceptors.response.use(async (response, request, options) =>
	browser ? response : retryUndecodable(response, request, options.fetch)
);

// Remember `guest_hold_token` from hold / best-available responses, 409s included.
generatedClient.interceptors.response.use(async (response, request) => {
	if (browser) await captureGuestHoldToken(response, request);
	return response;
});

/**
 * Response interceptor to handle 401 errors and refresh token automatically
 *
 * IMPORTANT: This is the PRIMARY mechanism for token refresh. It:
 * 1. Detects 401 (Unauthorized) errors from API calls
 * 2. Calls /api/auth/refresh which uses the httpOnly refresh token cookie
 * 3. The backend returns NEW access and refresh tokens (rotating tokens)
 * 4. Updates the auth store with the new access token
 * 5. Retries the original request with the new token
 *
 * Race condition protection:
 * - Uses `isRefreshing` flag to prevent multiple simultaneous refresh calls
 * - Queues requests that arrive during refresh
 * - Processes queue after refresh completes
 *
 * This prevents using a blacklisted refresh token which would cause logout.
 */
generatedClient.interceptors.response.use(async (response, request, options) => {
	// If response is not 401, return as-is
	if (response.status !== 401) {
		return response;
	}

	// Skip token refresh for auth endpoints to prevent infinite loops
	const isAuthEndpoint =
		request.url.includes('/auth/token') ||
		request.url.includes('/auth/refresh') ||
		request.url.includes('/auth/login') ||
		// The OIDC confirm routes answer 401 for a bad pending token: a refresh-and-retry is
		// pointless and a failed refresh would log the user out.
		request.url.includes('/auth/oidc/');

	if (isAuthEndpoint) {
		return response;
	}

	// IMPORTANT: Only attempt token refresh if user was previously authenticated
	// If there's no auth state at all, don't try to refresh (prevents infinite loops)
	if (!authStore.accessToken && !authStore.isAuthenticated) {
		return response;
	}

	// If we're already refreshing, queue this request
	if (isRefreshing) {
		return new Promise((resolve, reject) => {
			failedRequestsQueue.push({ resolve, reject, request, options, response });
		});
	}

	// A refresh already failed transiently and its retry is queued (#1496): don't
	// start another one per failing call; answer "unavailable" until it lands.
	if (authStore.refreshRetryPending) {
		return responseAfterFailedRefresh(new RefreshNetworkError(null), response);
	}

	isRefreshing = true;
	const sentWith = sentToken(request);

	try {
		// Use the centralized refresh method from authStore
		// This ensures only ONE refresh happens at a time, even if the proactive
		// timer in auth.svelte.ts also fires
		await authStore.refreshAccessToken();

		// Get the new access token
		const newAccessToken = authStore.accessToken;

		if (!newAccessToken) {
			console.error('[API CLIENT] No access token after refresh');
			processQueue(new Error('No access token after refresh'), null);
			isRefreshing = false;
			return response; // Return original 401 response
		}

		// Queued calls are checked one by one against their own token.
		processQueue(null, newAccessToken);

		// A session swap (impersonation, login as someone else) landed during the
		// refresh, or the call went out without a token: never replay it under
		// the new identity.
		if (!sentWith || !sameIdentity(sentWith, newAccessToken)) {
			isRefreshing = false;
			return response; // the original 401
		}

		// Retry the original request with the new token
		const newRequest = request.clone();
		newRequest.headers.set('Authorization', `Bearer ${newAccessToken}`);

		isRefreshing = false;

		// Return the retried request response
		return fetch(newRequest);
	} catch (error) {
		console.error('[API CLIENT] Token refresh error:', error);
		isRefreshing = false;
		const answer = responseAfterFailedRefresh(error, response);
		if (answer !== response) {
			// Transient (#1496): the session stays and the store retries the refresh.
			// Queued calls get the same "unavailable" answer instead of an error.
			failedRequestsQueue.forEach((p) => p.resolve(responseAfterFailedRefresh(error, response)));
			failedRequestsQueue = [];
			return answer;
		}
		// Definitive: authStore.refreshAccessToken() already logged out.
		processQueue(error, null);
		return response; // the original 401
	}
});

export * from './generated/sdk.gen';
export { generatedClient as client };
