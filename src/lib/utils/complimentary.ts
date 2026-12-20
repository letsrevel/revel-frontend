import type { TicketSaleSource } from '$lib/api/generated/types.gen';

/** Sale sources that mean the ticket was given away: the backend keeps its price at 0.00. */
const COMPLIMENTARY_SOURCES: readonly TicketSaleSource[] = ['invitation_comp', 'box_office_comp'];

/** True when a ticket's `sale_source` marks it as complimentary (a comp). */
export function isComplimentary(saleSource: TicketSaleSource | string | null | undefined): boolean {
	return !!saleSource && (COMPLIMENTARY_SOURCES as readonly string[]).includes(saleSource);
}
