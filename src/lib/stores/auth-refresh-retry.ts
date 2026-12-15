/**
 * Recovery from a token refresh that failed for a reason that says nothing
 * about the session (#1496).
 *
 * The refresh timer is a `setTimeout`. A phone or laptop that sleeps fires it
 * on wake, often before the network is back, and the server answers 502 when
 * the backend is briefly unreachable. Neither proves the refresh cookie is
 * dead, so the session is kept and the refresh is retried: on a backoff ladder
 * (the same one as the user/permissions retries, #1207), and at once when the
 * page becomes visible again or the browser comes back online. Only a
 * definitive failure (the refresh endpoint's 401 after its heal retry, or a
 * success response without a token) ends the session.
 */

import { decodeToken } from './jwt';
import { hydrationRetryDelay } from './auth-transient';
import { requestTokenRefresh } from './auth-refresh';

/** A non-2xx answer from POST /api/auth/refresh. */
export class RefreshResponseError extends Error {
	readonly status: number;

	constructor(status: number) {
		super(`Token refresh failed: ${status}`);
		this.name = 'RefreshResponseError';
		this.status = status;
	}
}

/** POST /api/auth/refresh got no response at all (offline, connection lost). */
export class RefreshNetworkError extends Error {
	constructor(cause: unknown) {
		super('Token refresh failed: no response', { cause });
		this.name = 'RefreshNetworkError';
	}
}

/**
 * Whether a bootstrap failure is the browser refusing the request outright
 * ("Failed to fetch"), most often an ad blocker. The refresh wraps it (#1496).
 */
export function isFetchBlocked(error: unknown): boolean {
	const cause = error instanceof RefreshNetworkError ? error.cause : error;
	return cause instanceof TypeError && cause.message === 'Failed to fetch';
}

/**
 * True when a failed refresh says nothing about the session: no response, a 429
 * or a 5xx. Any other error (401, a success without a token, a bug) is definitive.
 */
export function isTransientRefreshError(error: unknown): boolean {
	if (error instanceof RefreshNetworkError) return true;
	return error instanceof RefreshResponseError && (error.status === 429 || error.status >= 500);
}

/**
 * What an API call that got a 401 answers when its token refresh failed. A transient
 * failure keeps the session and retries (#1496), so the caller gets a 503 and treats
 * it as transient (hydration defers instead of logging out). A definitive failure
 * already ended the session: the caller keeps the original 401.
 */
export function responseAfterFailedRefresh(error: unknown, original: Response): Response {
	if (!isTransientRefreshError(error)) return original;
	return new Response(null, { status: 503, statusText: 'Token refresh pending' });
}

/**
 * Exchange the refresh cookie for a new access token (see auth-refresh.ts),
 * classifying the failure: `RefreshNetworkError` (no response),
 * `RefreshResponseError` (non-2xx), or a plain `Error` (2xx without a token).
 */
export async function fetchRefreshedAccessToken(): Promise<string> {
	let response: Response;
	try {
		response = await requestTokenRefresh();
	} catch (error) {
		throw new RefreshNetworkError(error);
	}
	if (!response.ok) throw new RefreshResponseError(response.status);
	let data: unknown = null;
	try {
		data = await response.json();
	} catch (error) {
		// The body stream broke (connection lost after the headers): no answer yet.
		// A SyntaxError is a server bug, not a network fault: it stays definitive.
		if (!(error instanceof SyntaxError)) throw new RefreshNetworkError(error);
	}
	if (
		data &&
		typeof data === 'object' &&
		'access' in data &&
		typeof data.access === 'string' &&
		data.access
	) {
		return data.access;
	}
	throw new Error('No access token returned');
}

/** Refresh on wake when the access token expires within this window (matches the timer's buffer). */
export const WAKE_REFRESH_WINDOW_MS = 5 * 60 * 1000;

/** Whether `token` is missing, unreadable, or expires within `windowMs`. */
export function tokenNeedsRefresh(
	token: string | null,
	windowMs = WAKE_REFRESH_WINDOW_MS
): boolean {
	if (!token) return true;
	const decoded = decodeToken(token);
	if (!decoded?.exp) return true;
	return decoded.exp * 1000 - Date.now() <= windowMs;
}

export interface RefreshRetryHooks {
	/** Run the refresh again (the store's single-flight `refreshAccessToken`). */
	refresh: () => Promise<void>;
	/** Whether a wake event should refresh now (session alive, token due). */
	shouldRefreshOnWake: () => boolean;
}

/**
 * Schedules retries of a transiently failed refresh, and refreshes on wake.
 * One pending retry at a time; `cancel()` on logout or once a refresh succeeds.
 */
export class RefreshRetry {
	private timer: ReturnType<typeof setTimeout> | null = null;
	private attempt = 0;

	constructor(private readonly hooks: RefreshRetryHooks) {
		if (typeof document === 'undefined' || typeof window === 'undefined') return;
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') this.onWake();
		});
		window.addEventListener('online', () => this.onWake());
	}

	/** Whether a retry is waiting. */
	get pending(): boolean {
		return this.timer !== null;
	}

	/**
	 * Whether the FIRST retry is waiting. A cold bootstrap counts as "loading" only
	 * until then: offline or with the request blocked, retries go on in the
	 * background, but the page must stop showing a loading state.
	 */
	get firstRetryPending(): boolean {
		return this.timer !== null && this.attempt <= 1;
	}

	/**
	 * Schedule the next retry on the backoff ladder. A failure while a retry is
	 * already queued (another caller's refresh) keeps that one: the ladder climbs
	 * per retry, not per failing caller.
	 */
	schedule(): void {
		if (this.timer) return;
		this.timer = setTimeout(() => {
			this.timer = null;
			this.run();
		}, hydrationRetryDelay(this.attempt));
		this.attempt++;
	}

	/** Drop any pending retry and reset the ladder. */
	cancel(): void {
		this.clearTimer();
		this.attempt = 0;
	}

	private onWake(): void {
		if (!this.pending && !this.hooks.shouldRefreshOnWake()) return;
		this.clearTimer();
		this.run();
	}

	private run(): void {
		// The store handles a failure itself (it schedules again or logs out); the
		// rejection only reaches here and is dropped on purpose.
		this.hooks.refresh().catch(() => undefined);
	}

	private clearTimer(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	}
}
