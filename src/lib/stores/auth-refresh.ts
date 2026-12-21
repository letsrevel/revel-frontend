/**
 * Transport for the client's token refresh (#950).
 *
 * The backend rotates refresh tokens and blacklists the old one, so two
 * refreshes that read the same cookie can't both succeed. This module:
 *
 * 1. Serialises refreshes across tabs with the Web Locks API, so tabs whose
 *    timers or 401 interceptors fire together rotate one after the other, each
 *    with the then-current cookie. (Within a tab the auth store already shares
 *    one in-flight promise.) Browsers without `navigator.locks` run unlocked.
 * 2. Heals a lost race it can't serialise (an SSR refresh in hooks.server.ts,
 *    or a reload landing mid-rotation): a 401 is retried once after a short
 *    delay, by which time the winner's Set-Cookie has landed.
 * 3. Clears a refresh cookie proven dead. The server no longer deletes cookies
 *    on a rejected refresh — that deletion could wipe a concurrent winner's
 *    fresh token. When the retry is rejected too, the 401's `rejected`
 *    fingerprint is sent to DELETE /api/auth/refresh, which clears the cookies
 *    only if the browser still holds that same token.
 * 4. Bounds every step (#1515), so a stalled network can't hold the single-flight
 *    refresh, and every 401 queued behind it, until the browser gives up. A step
 *    that runs out of time rejects like a lost connection: the caller keeps the
 *    session and retries later. Each POST gets REFRESH_REQUEST_TIMEOUT_MS,
 *    including its body; never lower it. The timeout itself never ends the
 *    session. But the backend may have rotated the token anyway: a next refresh
 *    that presents the spent token inside the backend's grace is accepted once;
 *    one that comes later, or follows a second lost refresh, is refused (a 401)
 *    and the session ends. So a slow server must still finish inside the timeout.
 */

const REFRESH_ENDPOINT = '/api/auth/refresh';
export const REFRESH_LOCK_NAME = 'revel-token-refresh';
export const REFRESH_RETRY_DELAY_MS = 400;

/** One refresh POST, body included, gets this long. Never lower it (see above). */
export const REFRESH_REQUEST_TIMEOUT_MS = 15_000;
/** The best-effort DELETE of a dead refresh cookie (it expires on its own anyway). */
export const REFRESH_CLEAR_TIMEOUT_MS = 5_000;
/**
 * The longest a tab holds the refresh lock: POST, heal delay, POST, DELETE.
 * Every step inside the lock is bounded, so this is a hard upper limit.
 */
export const REFRESH_LOCK_HOLD_MAX_MS =
	2 * REFRESH_REQUEST_TIMEOUT_MS + REFRESH_RETRY_DELAY_MS + REFRESH_CLEAR_TIMEOUT_MS;
/**
 * How long a tab waits for the lock before it gives up (a transient failure). Longer
 * than a holder can keep it, so a waiter behind a working refresh never gives up.
 */
export const REFRESH_LOCK_WAIT_MS = 40_000;

/** Why a bounded step was cut off. Not a TypeError, so it never reads as an ad blocker. */
function timeoutError(what: string): DOMException {
	return new DOMException(`${what} timed out`, 'TimeoutError');
}

/**
 * Run `fn` with an AbortSignal that fires after `ms`, and reject when it fires even
 * if `fn` ignores the signal (a body read that never ends).
 */
async function withTimeout<T>(
	ms: number,
	what: string,
	fn: (signal: AbortSignal) => Promise<T>
): Promise<T> {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expired = new Promise<never>((_resolve, reject) => {
		timer = setTimeout((): void => {
			const reason = timeoutError(what);
			controller.abort(reason);
			reject(reason);
		}, ms);
	});
	try {
		return await Promise.race([fn(controller.signal), expired]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Run `fn` while holding the cross-tab refresh lock, when the browser has one. The
 * wait for the lock is bounded (REFRESH_LOCK_WAIT_MS); once granted, the timer stops.
 */
export async function withRefreshLock<T>(
	fn: () => Promise<T>,
	waitMs: number = REFRESH_LOCK_WAIT_MS
): Promise<T> {
	const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
	if (!locks || typeof locks.request !== 'function') return fn();
	const controller = new AbortController();
	const timer = setTimeout((): void => controller.abort(timeoutError('Refresh lock wait')), waitMs);
	try {
		return await locks.request(REFRESH_LOCK_NAME, { signal: controller.signal }, (): Promise<T> => {
			clearTimeout(timer);
			return fn();
		});
	} finally {
		clearTimeout(timer);
	}
}

/**
 * The backend accepts the previous refresh token once within this window after
 * a rotation (REFRESH_TOKEN_REUSE_GRACE_SECONDS, revel-backend#1357).
 */
export const REFRESH_GRACE_MS = 30_000;
/**
 * The marker is written when the POST is sent; the backend window starts when the
 * rotation commits, which can be up to a whole request timeout later (#1533).
 */
export const LOST_REFRESH_SLACK_MS = REFRESH_REQUEST_TIMEOUT_MS;
const PENDING_REFRESH_KEY = 'revel-refresh-pending';

function setPendingMarker(value: string | null): void {
	try {
		if (value === null) localStorage.removeItem(PENDING_REFRESH_KEY);
		else localStorage.setItem(PENDING_REFRESH_KEY, value);
	} catch {
		// Storage unavailable (private mode, disabled): no marker, adopt as usual.
	}
}

/**
 * True while a refresh POST that started in the last REFRESH_GRACE_MS plus
 * LOST_REFRESH_SLACK_MS (in any tab) never got a response: the backend may have rotated the token while the
 * browser never stored the successor (an aborted fetch, a suspended page). A
 * cold load then refreshes instead of adopting the access cookie, so the spent
 * token is presented inside the grace window and the session recovers.
 */
export function refreshMayHaveBeenLost(now = Date.now()): boolean {
	const started = Number(readPendingMarker());
	return started > 0 && now - started < REFRESH_GRACE_MS + LOST_REFRESH_SLACK_MS;
}

function readPendingMarker(): string | null {
	try {
		return localStorage.getItem(PENDING_REFRESH_KEY);
	} catch {
		return null;
	}
}

async function postRefresh(): Promise<Response> {
	const marker = String(Date.now());
	setPendingMarker(marker);
	// The body is read inside the timeout too: the new token is in it, so the
	// browser has the outcome only once the body has arrived.
	const response = await withTimeout(
		REFRESH_REQUEST_TIMEOUT_MS,
		'Token refresh',
		async (signal: AbortSignal): Promise<Response> => {
			const sent = await fetch(REFRESH_ENDPOINT, {
				method: 'POST',
				credentials: 'include',
				signal
			});
			// A non-2xx answer is in its status: keep it when only the body breaks off.
			// A 2xx carries the token in its body: a broken one is a lost answer.
			const body = await sent.text().catch((error: unknown): string => {
				if (sent.ok || signal.aborted) throw error;
				return '';
			});
			const noBody = [204, 205, 304].includes(sent.status); // a Response refuses a body here
			return new Response(noBody ? null : body, { status: sent.status, headers: sent.headers });
		}
	);
	// Any response: the browser has the outcome. Leave another tab's newer
	// marker alone (refreshes overlap where Web Locks are missing).
	if (readPendingMarker() === marker) setPendingMarker(null);
	return response;
}

async function rejectedFingerprint(response: Response): Promise<string | null> {
	try {
		const body: unknown = await response.clone().json();
		if (body && typeof body === 'object' && 'rejected' in body) {
			return typeof body.rejected === 'string' ? body.rejected : null;
		}
	} catch {
		// No JSON body (e.g. "no refresh cookie" 401) — nothing to clear.
	}
	return null;
}

async function clearRejectedRefreshCookie(response: Response): Promise<void> {
	const rejected = await rejectedFingerprint(response);
	if (!rejected) return;
	try {
		await withTimeout(
			REFRESH_CLEAR_TIMEOUT_MS,
			'Refresh cookie clear',
			(signal: AbortSignal): Promise<Response> =>
				fetch(REFRESH_ENDPOINT, {
					method: 'DELETE',
					credentials: 'include',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ rejected }),
					signal
				})
		);
	} catch {
		// Best effort: the cookie expires on its own; the refresh still failed.
	}
}

/**
 * POST /api/auth/refresh under the cross-tab lock, retrying a 401 once, and
 * returns the final response for the caller to interpret.
 */
export function requestTokenRefresh(
	retryDelayMs: number = REFRESH_RETRY_DELAY_MS
): Promise<Response> {
	return withRefreshLock(async () => {
		let response = await postRefresh();
		if (response.status !== 401) return response;

		await new Promise((resolve) => {
			setTimeout(resolve, retryDelayMs);
		});
		response = await postRefresh();
		if (response.status === 401) await clearRejectedRefreshCookie(response);
		return response;
	});
}
