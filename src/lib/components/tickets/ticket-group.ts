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

/** A companion's own price is 0.00; the lists show it as included in the group price instead. */
export function showsGroupIncludedPrice(
	ticket: (GroupAware & { id?: string | null }) | null | undefined
): boolean {
	return isGroupCompanion(ticket);
}

/** Whether check-in asks staff for a PWYC price (PWYC tier paid offline or at the door). */
export function needsPwycPrice(
	ticket:
		| { tier?: { price_type?: string | null; payment_method?: string | null } | null }
		| null
		| undefined
): boolean {
	return (
		ticket?.tier?.price_type === 'pwyc' &&
		(ticket.tier.payment_method === 'offline' || ticket.tier.payment_method === 'at_the_door')
	);
}

/** Whether a group price string is a recorded (positive) amount. */
export function isRecordedGroupPrice(price: string | null | undefined): price is string {
	return !!price && parseFloat(price) > 0;
}

interface PriceAware extends GroupAware {
	id?: string | null;
	price_paid?: string | null;
	/** The lead's recorded price, carried by every member of a group (null for a single ticket). */
	group_price_paid?: string | null;
	tier?: { people_per_ticket?: number | null; pwyc_min?: string | null } | null;
}

/**
 * The amount to prefill when confirming payment for a group member. The group price is
 * recorded on the lead; a companion stores 0.00 but carries `group_price_paid`. A companion
 * gets it when positive, otherwise an empty string. A lead keeps the single-ticket rule
 * (recorded price, else the tier minimum).
 */
export function groupPricePrefill(ticket: PriceAware): string {
	if (isGroupCompanion(ticket)) {
		return isRecordedGroupPrice(ticket.group_price_paid) ? ticket.group_price_paid : '';
	}
	return ticket.price_paid || ticket.tier?.pwyc_min || '';
}

/**
 * Orders tickets so every group's lead comes first, keeping the members of a
 * group together at the position of its first member. Other tickets keep their
 * order. Used so a viewer opens on the main ticket, not on a companion.
 */
export function orderGroupsLeadFirst<T extends { id?: string | null; group_id?: string | null }>(
	tickets: readonly T[]
): T[] {
	const emitted = new Set<string>();
	const result: T[] = [];
	for (const ticket of tickets) {
		const groupId = ticket.group_id;
		if (!groupId) {
			result.push(ticket);
			continue;
		}
		if (emitted.has(groupId)) continue;
		emitted.add(groupId);
		const members = tickets.filter((t) => t.group_id === groupId);
		result.push(
			...members.filter((t) => t.id === groupId),
			...members.filter((t) => t.id !== groupId)
		);
	}
	return result;
}
