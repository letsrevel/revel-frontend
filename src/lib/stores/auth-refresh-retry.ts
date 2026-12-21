/**
 * Recovery from a token refresh that failed for a reason that says nothing
 * about the session (#1496).
 *
 * The refresh timer is a `setTimeout`. A phone or laptop that sleeps fires it
 * on wake, often before the network is back, and the server answers 502 when
 * the backend is briefly unreachable. Neither proves the refresh cookie is
 * dead, so the session is kept and the refresh is retried: on a backoff ladder
 * (the same one as the user/permissions retries, #1207), and at once when the
 * page becomes visible again or the browser comes back online. Only the refresh
 * endpoint's 401 after its heal retry ends the session (#1515): a success that is
 * not JSON or carries no token, or another 4xx (a proxy, a captive portal), says
 * nothing about the refresh cookie either.
 */

import { decodeToken } from './jwt';
import { hydrationRetryDelay } from './auth-transient';
import { getImpersonationInfo } from '$lib/utils/impersonation';
import { requestTokenRefresh } from './auth-refresh';
import { tokenUserId } from '$lib/utils/identity-fingerprint';

/** A non-2xx answer from POST /api/auth/refresh. */
export class RefreshResponseError extends Error {
	readonly status: number;

	constructor(status: number) {
		super(`Token refresh failed: ${status}`);
		this.name = 'RefreshResponseError';
		this.status = status;
	}
}

/** A 2xx from POST /api/auth/refresh without a usable token (not JSON, no `access`). */
export class RefreshMalformedError extends Error {
	constructor() {
		super('Token refresh failed: no access token returned');
		this.name = 'RefreshMalformedError';
	}
}

/** POST /api/auth/refresh got no response at all (offline, connection lost, timed out). */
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
 * True when a failed refresh says nothing about the session: no response, a 2xx
 * without a token, or any non-2xx except 401 (#1515). Only the refresh endpoint's
 * 401 (`isRefusedRefresh`) and an unknown error (a bug) are definitive.
 */
export function isTransientRefreshError(error: unknown): boolean {
	if (error instanceof RefreshNetworkError || error instanceof RefreshMalformedError) return true;
	return error instanceof RefreshResponseError && error.status !== 401;
}

/**
 * True for a failure the backend or the network will clear on its own: no response,
 * 429, 502, 503, 504. Retried without a limit. Any other transient failure (a 500
 * that repeats on every try, another 4xx, a 2xx without a token) keeps the session
 * too, but is retried only a few times (#1500, #1515).
 */
export function isCapacityRefreshError(error: unknown): boolean {
	if (error instanceof RefreshNetworkError) return true;
	return error instanceof RefreshResponseError && [429, 502, 503, 504].includes(error.status);
}

/** The refresh endpoint refused the refresh cookie (its 401, after the #950 heal retry). */
export function isRefusedRefresh(error: unknown): boolean {
	return error instanceof RefreshResponseError && error.status === 401;
}

/** A refresh returned another account (a sign-in in another tab): the session here ended. */
export class IdentitySwitchedError extends Error {
	constructor() {
		super('Token refresh returned another account');
		this.name = 'IdentitySwitchedError';
	}
}

/** No new refresh starts once sign-out has begun (#1500). */
export class RefreshBlockedError extends Error {
	constructor() {
		super('Token refresh blocked: sign-out in progress');
		this.name = 'RefreshBlockedError';
	}
}

/**
 * What an API call that got a 401 answers when its token refresh failed. While the
 * session is alive (a token in memory, or a refresh retry ahead), the caller gets a
 * neutral 503 and treats it as transient (hydration defers instead of logging out).
 * This covers a transient failure (#1496) and a refused refresh that belonged to an
 * older session (#1500). Once the session is gone, the caller keeps its 401.
 */
export function responseAfterFailedRefresh(sessionAlive: boolean, original: Response): Response {
	if (!sessionAlive) return original;
	return new Response(null, { status: 503, statusText: 'Token refresh pending' });
}

/**
 * Exchange the refresh cookie for a new access token (see auth-refresh.ts),
 * classifying the failure: `RefreshNetworkError` (no response, or it timed out),
 * `RefreshResponseError` (non-2xx), or `RefreshMalformedError` (2xx without a token).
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
		data = await response.json(); // already buffered by requestTokenRefresh
	} catch {
		// Not JSON (a captive portal page, a proxy): handled below as no token.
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
	throw new RefreshMalformedError();
}

/**
 * Whether two access tokens belong to the same signed-in identity: the same user
 * and the same impersonation state. An unreadable token never matches. Used to
 * never replay a call under another identity's token after a session swap.
 */
export function sameIdentity(a: string, b: string): boolean {
	const ua = tokenUserId(a);
	if (!ua || ua !== tokenUserId(b)) return false;
	return getImpersonationInfo(a).impersonatedById === getImpersonationInfo(b).impersonatedById;
}

/**
 * Whether a refreshed token belongs to another identity than this tab holds: the
 * token in memory, or the loaded profile (its user id). The refresh cookie is shared
 * by all tabs, so after a sign-in in another tab a refresh yields the new identity.
 * The store then starts a new session: drops the old profile, the old session's
 * in-flight calls, and the layout reloads the document.
 */
export function switchesIdentity(
	currentToken: string | null,
	profileUserId: string | undefined,
	refreshed: string
): boolean {
	const next = tokenUserId(refreshed);
	// No readable identity: from a known one that is a switch (fail safe); from none
	// there is nothing to mix up (and no reload on every refresh).
	if (!next) return !!currentToken && !!tokenUserId(currentToken);
	if (currentToken && !sameIdentity(currentToken, refreshed)) return true;
	return !!profileUserId && profileUserId !== next;
}

/** Tab wake events run a queued retry at most this often, so tab switching cannot defeat the backoff (back online skips it). */
export const MIN_WAKE_GAP_MS = 2_000;

/** A non-capacity 5xx is retried automatically until this many failures in a row (#1500). */
export const MAX_SERVER_ERROR_FAILURES = 3;

/** A stalled refresh resumes (navigation, a 401) at most this often: no storm against a failing server. */
export const STALLED_RESUME_GAP_MS = 30_000;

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
	private lastRunAt = 0;
	private attempt = 0;
	private serverErrors = 0;
	private stalledFlag = false;

	constructor(private readonly hooks: RefreshRetryHooks) {
		if (typeof document === 'undefined' || typeof window === 'undefined') return;
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') this.onWake(false);
		});
		// Back online is a real change, not tab switching: it skips the wake gap.
		window.addEventListener('online', () => this.onWake(true));
	}

	/**
	 * Whether automatic retries stopped after repeated non-capacity 5xx (#1500). The
	 * session is kept: the next wake, navigation (`resume`) or 401 renews again.
	 */
	get stalled(): boolean {
		return this.stalledFlag;
	}

	/**
	 * Handle a failed refresh. Returns whether the session is kept: true for any
	 * transient failure, with a retry scheduled unless a non-capacity 5xx repeated
	 * too often (then retries stop, `stalled`). False for a definitive failure.
	 */
	handleFailure(error: unknown): boolean {
		if (!isTransientRefreshError(error)) return false;
		// "In a row": a capacity failure (no response, 429, 502-504) breaks the streak,
		// also another caller's while a retry is queued.
		const capacity = isCapacityRefreshError(error);
		if (capacity) this.serverErrors = 0;
		if (this.timer) return true; // another caller's failure: the queued retry stays
		if (!capacity && ++this.serverErrors >= MAX_SERVER_ERROR_FAILURES) {
			this.stalledFlag = true;
			this.lastRunAt = Date.now(); // the attempt that just failed
			return true;
		}
		this.schedule();
		return true;
	}

	/**
	 * Run a stalled refresh again (navigation, a 401): at once, or when
	 * `STALLED_RESUME_GAP_MS` has passed since the last attempt. One run at most.
	 * Returns true only when the run started now (#1514): the caller can wait for it.
	 */
	resume(): boolean {
		if (!this.stalledFlag || this.timer) return false;
		const wait = this.lastRunAt + STALLED_RESUME_GAP_MS - Date.now();
		if (wait <= 0) {
			this.run();
			return true;
		}
		this.timer = setTimeout(() => {
			this.timer = null;
			this.run();
		}, wait);
		return false;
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
		this.lastRunAt = Date.now(); // the attempt that just failed
		this.timer = setTimeout(() => {
			this.timer = null;
			this.run();
		}, hydrationRetryDelay(this.attempt));
		this.attempt++;
	}

	/** Drop any pending retry and reset the ladder (and the stalled state). */
	cancel(): void {
		this.clearTimer();
		this.attempt = 0;
		this.serverErrors = 0;
		this.stalledFlag = false;
	}

	private onWake(online: boolean): void {
		if (!this.pending && !this.stalledFlag && !this.hooks.shouldRefreshOnWake()) return;
		if (!online && Date.now() - this.lastRunAt < MIN_WAKE_GAP_MS) return;
		this.clearTimer();
		this.run();
	}

	private run(): void {
		this.lastRunAt = Date.now();
		// The store handles a failure itself (it schedules again or logs out); the
		// rejection only reaches here and is dropped on purpose.
		this.hooks.refresh().catch(() => undefined);
	}

	private clearTimer(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	}
}
