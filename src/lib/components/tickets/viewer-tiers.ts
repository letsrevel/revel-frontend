/**
 * The tier list reports public stock. This corrects it once for the current
 * viewer (#1597), so cards, cart and seat map all read the same numbers.
 */
import type { TierRemainingTicketsSchema } from '$lib/api/generated/types.gen';
import type { TierSchemaWithId } from '$lib/types/tickets';
import { peoplePerTicket } from './cart.svelte';

export function viewerTiers(
	tiers: TierSchemaWithId[],
	remaining: TierRemainingTicketsSchema[] | undefined
): TierSchemaWithId[] {
	return tiers.map((tier) => {
		const people = peoplePerTicket(tier);
		// Sold out, but this viewer can still buy exactly one ticket. Also when
		// the event hides its capacity (`total_available` is null). Unit: places.
		if (tier.capacity_waived) {
			return {
				...tier,
				total_available: people,
				...(people > 1 ? { groups_available: 1 } : {})
			};
		}
		// A ticket holder with a waitlist offer sees 0 in the list, but my-status
		// has the right number.
		if (tier.total_available !== 0) return tier;
		const mine = remaining?.find((r) => r.tier_id === tier.id);
		if (!mine || mine.sold_out || mine.can_purchase === false) return tier;
		if (typeof mine.remaining !== 'number' || mine.remaining <= 0) return tier;
		return {
			...tier,
			total_available: mine.remaining,
			...(people > 1 ? { groups_available: Math.floor(mine.remaining / people) } : {})
		};
	});
}
