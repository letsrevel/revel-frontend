import { eventadminticketsGetTicket } from '$lib/api';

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
