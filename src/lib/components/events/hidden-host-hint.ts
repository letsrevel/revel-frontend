/**
 * The hint for owners and staff whom guests do not see in the guest list (#1650).
 * The show condition and the dismissal key live here.
 */
import type { VisibilityPreference } from '$lib/api/generated/types.gen';
import {
	isRSVP,
	isTicket,
	isUserStatusResponse,
	type UserEventStatus
} from '$lib/utils/eligibility';

/** Warning id in the shared dismissal store (`admin-warnings/dismissed`). */
export const HIDDEN_HINT_ID = 'hidden-from-guests';

/** Fixed scope, not an event id: one dismissal covers all events in this browser. */
export const HIDDEN_HINT_SCOPE = 'all-events';

/**
 * Whether this person is on the guest list: a ticket that is active or checked in,
 * or a "yes" RSVP. Same rule as the backend (`attending_user_ids` in
 * `events/utils/attendance.py`).
 */
export function isOnGuestList(status: UserEventStatus | null | undefined): boolean {
	if (!status) return false;
	const counts = (t: { status?: string }) => t.status === 'active' || t.status === 'checked_in';
	if (isUserStatusResponse(status)) {
		return (status.tickets ?? []).some(counts) || status.rsvp?.status === 'yes';
	}
	if (isTicket(status)) return counts(status);
	return isRSVP(status) && status.status === 'yes';
}

export function showsHiddenFromGuestsHint(viewer: {
	isOwner: boolean;
	isStaff: boolean;
	/** Null when the setting did not load: then there is no hint. */
	userVisibility: VisibilityPreference | null | undefined;
	userStatus: UserEventStatus | null | undefined;
	/** The event's `show_attendee_list` as a guest gets it. */
	guestsSeeList: boolean;
}): boolean {
	return (
		(viewer.isOwner || viewer.isStaff) &&
		viewer.userVisibility === 'never' &&
		isOnGuestList(viewer.userStatus) &&
		viewer.guestsSeeList
	);
}
