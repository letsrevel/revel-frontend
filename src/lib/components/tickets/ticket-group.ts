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

interface PriceAware extends GroupAware {
	id?: string | null;
	price_paid?: string | null;
	tier?: { people_per_ticket?: number | null; pwyc_min?: string | null } | null;
}

/**
 * The amount to prefill when confirming payment for a group member. The group price is
 * recorded on the lead; a companion stores 0.00. A companion gets the lead's price when
 * the lead row is in `tickets` and the price is positive, otherwise an empty string.
 * A lead keeps the single-ticket rule (recorded price, else the tier minimum).
 */
export function groupPricePrefill(
	ticket: PriceAware,
	tickets: readonly PriceAware[] | null | undefined
): string {
	if (isGroupCompanion(ticket)) {
		const lead = tickets?.find((t) => t.id === ticket.group_id);
		return lead?.price_paid && parseFloat(lead.price_paid) > 0 ? lead.price_paid : '';
	}
	return ticket.price_paid || ticket.tier?.pwyc_min || '';
}
