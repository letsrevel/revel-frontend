import { isComplimentary } from '$lib/utils/complimentary';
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
		| {
				tier?: { price_type?: string | null; payment_method?: string | null } | null;
				sale_source?: string | null;
		  }
		| null
		| undefined
): boolean {
	// A comp stays at 0.00: the backend ignores any price_paid.
	if (isComplimentary(ticket?.sale_source)) return false;
	return (
		ticket?.tier?.price_type === 'pwyc' &&
		(ticket.tier.payment_method === 'offline' || ticket.tier.payment_method === 'at_the_door')
	);
}

/**
 * The PWYC amount to prefill at check-in or payment confirmation. One rule for
 * every ticket: a recorded price, else the tier minimum. For a group the tier
 * range already applies to the whole group's single ticket.
 */
export function pwycPrefill(
	ticket:
		{ price_paid?: string | null; tier?: { pwyc_min?: string | null } | null } | null | undefined
): string {
	return ticket?.price_paid || ticket?.tier?.pwyc_min || '';
}

interface StockAware {
	people_per_ticket?: number | null;
	groups_available?: number | null;
	total_available?: number | null;
}

/**
 * Whether a tier is known to be sold out, as TierCard decides it. A group tier
 * counts its stock in whole groups (`groups_available`), so it is sold out at 0
 * groups even when a few single places are left over. Otherwise only
 * `total_available === 0` counts: null is "unlimited" or "withheld".
 */
export function tierSoldOut(tier: StockAware): boolean {
	if ((tier.people_per_ticket ?? 1) > 1 && tier.groups_available != null) {
		return tier.groups_available === 0;
	}
	return tier.total_available === 0;
}
