/** Group-ticket helpers shared by ticket lists and dialogs. */

interface GroupAware {
	group_id?: string | null;
	tier?: { people_per_ticket?: number | null } | null;
}

/** The size of the ticket's group (tier.people_per_ticket), or null for a single ticket. */
export function groupSizeOf(ticket: GroupAware | null | undefined): number | null {
	if (!ticket?.group_id) return null;
	return ticket.tier?.people_per_ticket ?? null;
}

/** Whether the ticket is a companion (a group member that is not the lead). */
export function isGroupCompanion(
	ticket: (GroupAware & { id?: string | null }) | null | undefined
): boolean {
	return !!ticket?.group_id && ticket.id !== ticket.group_id;
}
