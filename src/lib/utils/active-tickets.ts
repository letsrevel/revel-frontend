import {
	getActiveTickets,
	isTicket,
	isUserStatusResponse,
	type EventTicketSchemaActual,
	type UserEventStatus
} from './eligibility';

/** The tickets of any my-status shape that are not cancelled. */
export function activeTicketsOf(status: UserEventStatus | null): EventTicketSchemaActual[] {
	if (!status) return [];
	if (isUserStatusResponse(status)) return getActiveTickets(status);
	// Legacy format: a single ticket.
	if (isTicket(status)) return status.status !== 'cancelled' ? [status] : [];
	return [];
}
