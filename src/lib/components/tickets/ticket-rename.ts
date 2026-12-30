/**
 * True when the holder name of a ticket can be changed. The backend refuses it
 * once checked in or cancelled. A ticket for another person has no holder name:
 * its name is that person.
 */
export function canRenameHolder(
	ticket:
		{ id?: string | null; status?: string | null; day_member?: object | null } | null | undefined
): boolean {
	if (!ticket?.id || ticket.day_member) return false;
	return ticket.status !== 'checked_in' && ticket.status !== 'cancelled';
}
