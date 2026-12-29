import { eventadminticketsGetTicket } from '$lib/api';
import { isMemberCode } from '$lib/utils/member-qr';
import { isSeriesPassCode } from '$lib/utils/series-pass-qr';
import type { CheckInAttempt } from './checkin-request';
import { DayMemberCheckInError } from './door-day-member';

/** The ticket detail: it has what a list row does not (ban and name flags, note). */
export function fetchDoorTicket(
	target: { eventId: string; accessToken: string | null | undefined },
	ticketId: string
) {
	return eventadminticketsGetTicket({
		path: { event_id: target.eventId, ticket_id: ticketId },
		headers: { Authorization: `Bearer ${target.accessToken}` }
	});
}

/**
 * Staff are asked to confirm a person that no dialog showed: load that person, so
 * that the question can warn about a ban. A membership card or a pass names no
 * ticket, so there is nothing to load. When the load fails, the person stays
 * without flags: the ban standing is unknown.
 */
export async function addPersonToRefusal(
	err: unknown,
	attempt: CheckInAttempt,
	target: Parameters<typeof fetchDoorTicket>[0]
): Promise<void> {
	if (!(err instanceof DayMemberCheckInError) || err.code !== 'day_member_confirm_person') return;
	const { code, preview } = attempt;
	if (preview?.person || isMemberCode(code) || isSeriesPassCode(code)) return;
	// No log: the failure can repeat the person's code.
	const response = await fetchDoorTicket(target, code).catch(() => null);
	err.person = response?.data?.day_member ?? { state: 'waiting', full_name: err.fullName };
}
