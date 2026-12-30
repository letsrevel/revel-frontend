import * as m from '$lib/paraglide/messages.js';
import { error } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { log, type LogFields } from './logger';

/**
 * The API client resolves HTTP errors instead of throwing, so a throttled
 * (429) or failing (5xx) backend looks exactly like "no data" to an SSR
 * loader — and most public loaders map "no data" to a 404. That tells a
 * merely rate-limited visitor (and every crawler) that a live page does not
 * exist (#890). Call this before concluding 404/410 from an empty response:
 * it turns a throttled upstream into a 429 (with `Retry-After` when present) and other transient failures into a 503 "try again in a moment"
 * page and returns normally for everything else.
 */
export function throwIfTransientUpstream(response: Response | undefined): void {
	const status = response?.status;
	if (status === 429) {
		// Answer 429 to the client (not a 5xx), and keep the backend's Retry-After.
		const retryAfter = response?.headers.get('retry-after');
		if (retryAfter) {
			try {
				getRequestEvent().setHeaders({ 'retry-after': retryAfter });
			} catch {
				// Not inside a request (or headers already sent): the status still carries.
			}
		}
		throw error(429, m['serverErrors.public.serviceUnavailable']());
	}
	if (typeof status === 'number' && status >= 500) {
		throw error(503, m['serverErrors.public.serviceUnavailable']());
	}
}

/** The parts of an API-client result that {@link throwIfUpstreamFailed} inspects. */
interface ApiResult {
	error?: unknown;
	response?: Response;
}

/** An API-client result, as {@link isTemporaryFailure} reads it. */
interface ApiDataResult extends ApiResult {
	data?: unknown;
}

/**
 * For `+server.ts` proxy routes: if an API-client call did not succeed, log it
 * with the upstream status and error body, then throw an HttpError the browser
 * can act on. Upstream 4xx pass through unchanged (a backend 403 must reach the
 * UI as a 403 so it can say "no permission"); a 5xx, or no response at all,
 * becomes 502. Returns normally on a 2xx.
 *
 * Needed for the same reason as {@link throwIfTransientUpstream}: the client
 * resolves HTTP errors instead of throwing, so a `try/catch` around the call
 * never sees them and a bare `if (!data) throw error(500)` discards the status
 * and body — leaving Loki with nothing but "Failed to update potluck item".
 */
export function throwIfUpstreamFailed(
	event: string,
	result: ApiResult,
	message: string,
	fields: LogFields = {}
): void {
	const status = result.response?.status;
	if (status !== undefined && status >= 200 && status < 300) {
		return;
	}
	const context = { ...fields, upstream_status: status, upstream_error: result.error };
	if (status !== undefined && status >= 400 && status < 500) {
		log.warning(event, context);
		throw error(status, message);
	}
	log.error(event, context);
	throw error(502, message);
}

/**
 * For public detail loaders: call after {@link throwIfTransientUpstream} and
 * after the loader's own 404/410 handling. Any other upstream 4xx (400, 401,
 * 403, ...) is logged with its status, then thrown with that same status
 * instead of falling through to a "not found" page (#1467). A 403 uses
 * `forbiddenMessage` when given. Returns normally for any other status.
 */
export function throwIfUnexpectedClientError(
	event: string,
	response: Response | undefined,
	message: string,
	fields: LogFields = {},
	forbiddenMessage?: string
): void {
	const status = response?.status;
	if (status === undefined || status < 400 || status >= 500) return;
	if (status === 404 || status === 410 || status === 429) return;
	log.warning(event, { ...fields, upstream_status: status });
	throw error(status, status === 403 && forbiddenMessage ? forbiddenMessage : message);
}

/**
 * True when an API-client call failed in a way that says nothing about the
 * resource or the caller's rights, so that it can succeed a moment later: no
 * response at all, a 429, a 5xx, or a success without data. Any other 4xx is a
 * refusal and returns false. The client never throws for these, and `error` can
 * be `{}`, so test the result with this and not with `try/catch` or `error`.
 */
export function isTemporaryFailure(result: ApiDataResult): boolean {
	const status = result.response?.status;
	if (status === 429) return true;
	if (status !== undefined && status >= 400) return status >= 500;
	return result.data === undefined;
}

/**
 * For loaders that must not render without the data: on a temporary failure
 * (see {@link isTemporaryFailure}) log it with the upstream status, then throw
 * a 429 (with `Retry-After`) for a throttled backend and a 503 for everything
 * else, a missing response included. Returns normally otherwise, a refusal too.
 */
export function throwIfTemporaryFailure(
	event: string,
	result: ApiDataResult,
	fields: LogFields = {}
): void {
	if (!isTemporaryFailure(result)) return;
	log.error(event, { ...fields, upstream_status: result.response?.status });
	throwIfTransientUpstream(result.response);
	throw error(503, m['serverErrors.public.serviceUnavailable']());
}
