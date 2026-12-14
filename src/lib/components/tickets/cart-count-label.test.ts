import { describe, it, expect } from 'vitest';
import { cartCountLabel } from './cart-count-label';
import { EventCart } from './cart.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';
import * as m from '$lib/paraglide/messages.js';

function cartWith(peoplePerTicket: number, quantity: number): EventCart {
	const cart = new EventCart({ remainingFor: () => undefined, eventRemaining: () => null });
	const tier = {
		id: 't',
		name: 'T',
		price: '10',
		currency: 'EUR',
		payment_method: 'online',
		seat_assignment_mode: 'none',
		people_per_ticket: peoplePerTicket
	} as TierSchemaWithId;
	cart.setQuantity(tier, quantity);
	return cart;
}

describe('cartCountLabel', () => {
	it('counts tickets for a single-ticket cart', () => {
		const cart = cartWith(1, 3);
		expect(cart.hasGroupTier).toBe(false);
		expect(cartCountLabel(cart)).toBe(m['cart.ticketCount']({ count: 3 }));
	});

	it('counts people when the cart holds a group tier', () => {
		const cart = cartWith(2, 2);
		expect(cart.hasGroupTier).toBe(true);
		expect(cartCountLabel(cart)).toBe(m['groupTickets.buy.peopleCount']({ count: 4 }));
	});
});
