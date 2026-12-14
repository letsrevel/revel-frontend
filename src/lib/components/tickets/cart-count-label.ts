/** The cart's count text: people when the cart holds a group tier, else tickets. */
import * as m from '$lib/paraglide/messages.js';
import type { EventCart } from './cart.svelte';

export function cartCountLabel(cart: Pick<EventCart, 'hasGroupTier' | 'totalPlaces'>): string {
	return cart.hasGroupTier
		? m['groupTickets.buy.peopleCount']({ count: cart.totalPlaces })
		: m['cart.ticketCount']({ count: cart.totalPlaces });
}
