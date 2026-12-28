/**
 * The tier list reports public stock. This corrects it once for the current
 * viewer (#1597), so cards, cart and seat map all read the same numbers.
 * Only `capacity_waived` decides: it follows the checkout, for an invitation
 * and for a waitlist offer.
 */
import type { TierSchemaWithId } from '$lib/types/tickets';
import { peoplePerTicket } from './cart.svelte';

export function viewerTiers(tiers: TierSchemaWithId[]): TierSchemaWithId[] {
	return tiers.map((tier) => {
		if (!tier.capacity_waived) return tier;
		// Sold out, but this viewer can still buy exactly one ticket. Also when
		// the event hides its capacity (`total_available` is null). Unit: places.
		const people = peoplePerTicket(tier);
		return {
			...tier,
			total_available: people,
			...(people > 1 ? { groups_available: 1 } : {})
		};
	});
}
