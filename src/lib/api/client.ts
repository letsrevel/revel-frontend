/**
 * Re-export the generated client and SDK
 * The SDK functions handle auth automatically via client configuration
 */
import { client as generatedClient } from './generated/client.gen';
import type { ResolvedRequestOptions } from './generated/client';
import { authStore } from '$lib/stores/auth.svelte';
import { responseAfterFailedRefresh, sameIdentity } from '$lib/stores/auth-refresh-retry';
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

// The auth session (store generation) each request went out in, recorded with its token.
const sentGenerations = new WeakMap<Request, number>();
// An unsent copy of each authenticated request with a body: sending a Request
// consumes its body, and a consumed Request can no longer be cloned for a replay.
const replayCopies = new WeakMap<Request, Request>();

/**
 * Whether `token` may replace the token `request` went out with: the call carried a
 * token, it was sent in the CURRENT session (not one that a login, sign-out or swap
 * replaced since, #1500), and `token` is the same identity (#1496).
 */
function mayReplayWith(request: Request, token: string): boolean {
	const sent = sentToken(request);
	return (
		!!sent &&
		sentGenerations.get(request) === authStore.sessionGeneration &&
		sameIdentity(sent, token)
	);
}

/** Send `request` again, once, with `token` (not through the interceptors: no loop). */
function replay(request: Request, token: string): Promise<Response> {
	const newRequest = (replayCopies.get(request) ?? request).clone();
	newRequest.headers.set('Authorization', `Bearer ${token}`);
	return fetch(newRequest);
}

/**
 * Process all queued requests after token refresh completes
 */
function processQueue(error: unknown | null, token: string | null = null) {
	failedRequestsQueue.forEach((promise) => {
		if (error) {
			promise.reject(error);
		} else {
			// Replay only in the session and under the identity the call was sent with
			// (#1496, #1500): a call sent without a token, by another user or in an
			// earlier session keeps its own 401.
			if (!token || !mayReplayWith(promise.request, token)) {
				promise.resolve(promise.response);
				return;
			}
			replay(promise.request, token)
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
		sentGenerations.set(request, authStore.sessionGeneration);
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

	// Last, so the copy carries every header set above.
	if (token && request.body) replayCopies.set(request, request.clone());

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
		// A cold-loaded session whose refresh retries stopped after server errors
		// (#1500): renew now. The anonymous call itself is not sent again.
		authStore.resumeStalledRefresh();
		return response;
	}

	// Impersonation sessions cannot be renewed: the 401 stands.
	if (authStore.isImpersonated) {
		return response;
	}

	// A newer token of the same session is already in memory (a renewal landed while
	// this call was in flight, #1500): use it once instead of renewing again.
	const current = authStore.accessToken;
	if (current && current !== sentToken(request) && mayReplayWith(request, current)) {
		return replay(request, current);
	}

	// If we're already refreshing, queue this request
	if (isRefreshing) {
		return new Promise((resolve, reject) => {
			failedRequestsQueue.push({ resolve, reject, request, options, response });
		});
	}

	// A refresh already failed transiently and its retry is queued (#1496), or the
	// retries stalled after server errors (#1500): don't start a refresh per failing
	// call; answer "unavailable" until it lands. A stalled one resumes, throttled:
	// when a renewal runs now (resumed here, or already by a navigation or a wake),
	// this call waits for it and is replayed below (#1514).
	if (authStore.refreshRetryPending) return responseAfterFailedRefresh(true, response);
	if (authStore.refreshStalled && !authStore.resumeStalledRefresh()) {
		return responseAfterFailedRefresh(true, response);
	}

	isRefreshing = true;

	try {
		// The centralized, single-flight renewal (shared with the store's timer).
		// Wait for the TOKEN only, never for the user/permissions hydration that
		// follows it: those requests pass through here too (#1501).
		await authStore.renewAccessToken();

		// Get the new access token
		const newAccessToken = authStore.accessToken;

		if (!newAccessToken) {
			console.error('[API CLIENT] No access token after refresh');
			processQueue(new Error('No access token after refresh'), null);
			isRefreshing = false;
			return response; // Return original 401 response
		}

		// Queued calls are checked one by one against their own token and session.
		processQueue(null, newAccessToken);
		isRefreshing = false;

		// A session swap or a new login landed during the refresh, or the call went
		// out without a token: never replay it under the new session's token.
		if (!mayReplayWith(request, newAccessToken)) {
			return response; // the original 401
		}

		return replay(request, newAccessToken);
	} catch (error) {
		console.error('[API CLIENT] Token refresh error:', error);
		isRefreshing = false;
		// Session still alive (transient failure with a retry ahead, or a refused
		// refresh of an older session, #1500): a neutral "unavailable" for every
		// waiting call. Session gone (refused, so the store logged out): the 401.
		if (authStore.sessionAlive) {
			failedRequestsQueue.forEach((p) => p.resolve(responseAfterFailedRefresh(true, p.response)));
			failedRequestsQueue = [];
			return responseAfterFailedRefresh(true, response);
		}
		processQueue(error, null);
		return response; // the original 401
	}
});

export * from './generated/sdk.gen';
export { generatedClient as client };
