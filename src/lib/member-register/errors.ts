import * as m from '$lib/paraglide/messages.js';
import { getNumberLocale } from '$lib/utils/date';
import { backendMessage } from '$lib/utils/api-error-detail';
import { RegisterApiError } from './api';

export type RegisterAction =
	| 'save'
	| 'update'
	| 'end'
	| 'delete'
	| 'export'
	| 'invite'
	| 'invite-all'
	| 'merge'
	| 'unlink'
	| 'lookup';

/**
 * The register writes that can cancel or move an entry's live subscription.
 * Only these can answer the backend's "needs manage_subscriptions" 403; every
 * other 403 (a lost permission, an owner-only route) keeps the generic copy.
 */
const SUBSCRIPTION_GUARDED: ReadonlySet<RegisterAction> = new Set([
	'update',
	'end',
	'merge',
	'unlink'
]);

export interface DescribedError {
	/** 409: the entry changed since the page loaded; callers refetch. */
	stale: boolean;
	/** 429: rate-limited; retrying right away cannot succeed. */
	throttled?: boolean;
	/** Our translated lead sentence. */
	message: string;
	/** The server's own (translated) detail, when it adds something. */
	detail: string | null;
}

/** "3 hours" / "20 minutes" in the UI language; rounds up so it never undersells the wait. */
export function formatWait(seconds: number): string {
	const hours = seconds >= 3600;
	const value = hours ? Math.ceil(seconds / 3600) : Math.max(1, Math.ceil(seconds / 60));
	return new Intl.NumberFormat(getNumberLocale(), {
		style: 'unit',
		unit: hours ? 'hour' : 'minute',
		unitDisplay: 'long'
	}).format(value);
}

function throttledMessage(action: RegisterAction, retryAfter: number | null): string {
	if (action === 'export') return m['memberRegister.errorExportThrottled']();
	if (action === 'lookup') {
		return retryAfter
			? m['memberPeople.byAccount.throttledIn']({ time: formatWait(retryAfter) })
			: m['memberPeople.byAccount.throttled']();
	}
	if (action === 'invite-all') {
		// Retry-After tells a burst throttle (seconds) from the rolling 5-per-24h one (hours).
		return retryAfter
			? m['memberRegister.errorInviteAllThrottledIn']({ time: formatWait(retryAfter) })
			: m['memberRegister.errorInviteAllThrottled']();
	}
	return m['memberRegister.errorThrottled']();
}

/**
 * Turn a failed register call into UI copy. Status drives the lead sentence.
 *
 * - 403 on an update, end, merge or unlink: the write would cancel or move a
 *   live register subscription and the user lacks `manage_subscriptions`. The
 *   body is generic, so no detail. A 403 on any other action keeps the generic copy.
 * - 409: the backend sentence (`server`) is specific (changed under us, two live
 *   subscriptions, live subscription, recorded payments) and becomes the message.
 *   Without one, the stale copy applies, or the delete-linked copy for `delete`.
 *   The detail stays `null`: the sentence is already the message.
 */
export function describeRegisterError(error: unknown, action: RegisterAction): DescribedError {
	const status = error instanceof RegisterApiError ? error.status : 0;
	const server = error instanceof RegisterApiError ? backendMessage(error.body) : null;

	if (status === 429) {
		return {
			stale: false,
			throttled: true,
			message: throttledMessage(
				action,
				error instanceof RegisterApiError ? error.retryAfterSeconds : null
			),
			detail: null
		};
	}
	if (status === 403 && SUBSCRIPTION_GUARDED.has(action)) {
		return {
			stale: false,
			message: m['memberRegister.errorNeedsSubscriptionsPermission'](),
			detail: null
		};
	}
	if (status === 409) {
		const fallback =
			action === 'delete'
				? m['memberRegister.errorDeleteLinked']()
				: m['memberRegister.errorStale']();
		return { stale: action !== 'delete', message: server ?? fallback, detail: null };
	}
	if (status === 404 && action === 'lookup') {
		// A 404 that is not `user_not_found` (that one never reaches here) is a broken
		// route or org, not a stale register entry.
		return { stale: false, message: m['memberRegister.errorGeneric'](), detail: null };
	}
	if (status === 404) {
		return { stale: true, message: m['memberRegister.errorNotFound'](), detail: null };
	}
	if (status === 400 || status === 422) {
		return { stale: false, message: server ?? m['memberRegister.errorInvalid'](), detail: null };
	}
	return { stale: false, message: m['memberRegister.errorGeneric'](), detail: null };
}
