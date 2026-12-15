/**
 * Group-ticket helpers shared by ticket lists and dialogs (#1770).
 *
 * A group is ONE ticket for every user-facing purpose: the backend never sends
 * the other people's internal tickets, only `group_size` (how many people the
 * ticket admits) and `group_members` (the people other than the holder).
 */

interface GroupAware {
	group_size?: number | null;
}

interface MemberAware extends GroupAware {
	group_members?: ReadonlyArray<{ id: string; guest_name: string }> | null;
}

/** How many people the ticket admits, or null for a single ticket. */
export function groupSizeOf(ticket: GroupAware | null | undefined): number | null {
	const size = ticket?.group_size;
	return size != null && size > 1 ? size : null;
}

/** The names of the people other than the holder, in the backend's order. */
export function groupMemberNames(ticket: MemberAware | null | undefined): string[] {
	return (ticket?.group_members ?? []).map((member) => member.guest_name).filter((name) => !!name);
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
