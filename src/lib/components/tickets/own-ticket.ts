/**
 * Does the buyer already hold their OWN ticket of a tier (#1611)? Read from the
 * tickets of my-status. A ticket with `day_member` set is for another person.
 */
export interface HeldTicket {
	status?: string | null;
	tier?: { id?: string | null } | null;
	/** Set on a ticket of a series pass: the API does not count it. */
	series_pass?: unknown;
}

// TODO(#1611) dump 2: the ticket responses have no `day_member` yet, so read it
// defensively; use the generated field when they have it.
function isForAnotherPerson(ticket: HeldTicket): boolean {
	return 'day_member' in ticket && !!ticket.day_member;
}

export function holdsOwnTicket(tickets: readonly HeldTicket[], tierId: string): boolean {
	return tickets.some(
		(ticket) =>
			ticket.tier?.id === tierId &&
			ticket.status !== 'cancelled' &&
			!ticket.series_pass &&
			!isForAnotherPerson(ticket)
	);
}
