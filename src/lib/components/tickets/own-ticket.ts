/**
 * Does the buyer already hold their OWN ticket of a tier (#1611)? Read from the
 * tickets of my-status. A ticket with `day_member` set is for another person.
 */
import type { UserTicketSchema } from '$lib/api/generated/types.gen';

export interface HeldTicket {
	status?: string | null;
	tier?: { id?: string | null } | null;
	/** Set on a ticket of a series pass: the API does not count it. */
	series_pass?: unknown;
	/** Set on a ticket for another person. */
	day_member?: UserTicketSchema['day_member'];
}

export function holdsOwnTicket(tickets: readonly HeldTicket[], tierId: string): boolean {
	return tickets.some(
		(ticket) =>
			ticket.tier?.id === tierId &&
			ticket.status !== 'cancelled' &&
			!ticket.series_pass &&
			!ticket.day_member
	);
}
