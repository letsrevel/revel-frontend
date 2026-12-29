import * as m from '$lib/paraglide/messages.js';
import { eventadminticketsCheckInTicket } from '$lib/api';
import type {
	CheckInPayloadSchema,
	CheckInResponseSchema,
	MemberScanResponseSchema
} from '$lib/api/generated/types.gen';
import {
	isCheckInWindowError,
	isDayMemberCheckInError,
	isErrorDetail
} from '$lib/utils/api-error-detail';
import { CheckInWindowError, checkInWindowTitle } from './check-in-window';
import {
	DayMemberCheckInError,
	dayMemberRefusalTitle,
	type DoorDayMember
} from './door-day-member';

/** What staff chose for one check-in. The choices add up over the retries of the same code. */
export interface CheckInChoices {
	pricePaid?: string;
	force?: boolean;
	confirmPerson?: boolean;
	withoutMembership?: boolean;
}

/** One check-in: the code as it was scanned, and what staff chose for it. */
export interface CheckInAttempt extends CheckInChoices {
	code: string;
	/** What the confirm dialog showed before the request, so that it is not shown again. */
	preview?: { note?: string | null; person?: DoorDayMember | null };
}

/** A refusal that staff can answer: the check-in window, or the person of the ticket. */
export type CheckInRefusal = CheckInWindowError | DayMemberCheckInError;

export function isCheckInRefusal(err: unknown): err is CheckInRefusal {
	return err instanceof CheckInWindowError || err instanceof DayMemberCheckInError;
}

export function checkInRefusalTitle(err: CheckInRefusal): string {
	return err instanceof CheckInWindowError ? checkInWindowTitle(err) : dayMemberRefusalTitle(err);
}

/** A failed check-in request: the localized reason plus the HTTP status. */
type CheckInRequestError = Error & { status?: number; silent: true };

/** Only the keys that staff chose; `undefined` when there is none. */
function checkInBody(choices: CheckInChoices): CheckInPayloadSchema | undefined {
	const body: CheckInPayloadSchema = {
		...(choices.pricePaid ? { price_paid: choices.pricePaid } : {}),
		...(choices.force ? { force: true } : {}),
		...(choices.confirmPerson ? { confirm_person: true } : {}),
		...(choices.withoutMembership ? { without_membership: true } : {})
	};
	return Object.keys(body).length > 0 ? body : undefined;
}

/** POST one check-in. Throws a {@link CheckInRefusal} when staff can answer the refusal. */
export async function requestCheckIn(
	target: { eventId: string; accessToken: string | null | undefined; timeZone?: string | null },
	attempt: CheckInAttempt
): Promise<CheckInResponseSchema | MemberScanResponseSchema | undefined> {
	const response = await eventadminticketsCheckInTicket({
		path: { event_id: target.eventId, code: attempt.code },
		body: checkInBody(attempt),
		headers: { Authorization: `Bearer ${target.accessToken}` }
	});
	if (!response.error) return response.data;

	const status = response.response?.status;
	if (isCheckInWindowError(response.error)) {
		throw new CheckInWindowError(response.error, status ?? 400, target.timeZone ?? undefined);
	}
	if (status === 409 && isDayMemberCheckInError(response.error)) {
		throw new DayMemberCheckInError(response.error);
	}
	const detail =
		(isErrorDetail(response.error) ? response.error.detail : null) ??
		m['eventTicketsAdmin.checkInError']();
	// silent: the caller shows the specific message; without the flag the global
	// mutations.onError in +layout.svelte adds a second generic "Action failed"
	// toast for the same failure.
	const failure: CheckInRequestError = Object.assign(new Error(detail), {
		status,
		silent: true as const
	});
	throw failure;
}

/**
 * The reason a failed ticket lookup shows staff: retrying only helps for some
 * statuses. Null when there is no specific reason (a 5xx without detail): the
 * scanner then keeps its generic "try again" text.
 */
export function lookupFailureMessage(status: number | undefined, error: unknown): string | null {
	// 422 = the code is not even a valid id: request-validation jargon stays hidden.
	if (status === 404 || status === 422) return m['eventTicketsAdmin.scanError_notFound']();
	if (status === 401) return m['eventTicketsAdmin.scanError_sessionExpired']();
	if (status === 403) return m['eventTicketsAdmin.scanError_forbidden']();
	return isErrorDetail(error) ? error.detail : null;
}

/**
 * The reason a failed pass or member check-in shows staff. A 401/403 uses the
 * ticket-path text. A 404/422 gets a code-neutral text: "Ticket not found for
 * this event" would be wrong for a membership card or a pass, and the backend's
 * own 404 detail is not translated.
 */
export function checkInScanFailureMessage(err: unknown): string {
	const status = (err as { status?: number } | null)?.status;
	if (status === 401) return m['eventTicketsAdmin.scanError_sessionExpired']();
	if (status === 403) return m['eventTicketsAdmin.scanError_forbidden']();
	if (status === 404 || status === 422) return m['eventTicketsAdmin.scanError_invalidCode']();
	return err instanceof Error ? err.message : m['eventTicketsAdmin.checkInError']();
}
