import { describe, it, expect } from 'vitest';
import {
	EventCart,
	quickBuyEligible,
	MAX_TICKETS_PER_GROUP,
	TICKET_NOTE_MAX_LENGTH
} from './cart.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';

function makeTier(overrides: Partial<TierSchemaWithId> = {}): TierSchemaWithId {
	return {
		id: overrides.id ?? crypto.randomUUID(),
		name: 'GA',
		payment_method: 'online',
		price_type: 'fixed',
		seat_assignment_mode: 'none',
		currency: 'EUR',
		price: '25.00',
		total_available: 100,
		...overrides
	} as TierSchemaWithId;
}
const noLimits = { remainingFor: () => undefined, eventRemaining: () => null };

describe('quickBuyEligible', () => {
	it('accepts fixed-price unseated tiers', () => {
		expect(quickBuyEligible(makeTier())).toBe(true);
	});
	it('accepts pwyc and names-required tiers now (sheet handles the extra input)', () => {
		expect(quickBuyEligible(makeTier({ price_type: 'pwyc' }))).toBe(true);
	});
	it('accepts best-available seated tiers now (stepper; zone/accessible collected in the sheet)', () => {
		expect(quickBuyEligible(makeTier({ seat_assignment_mode: 'best_available' }))).toBe(true);
	});
	it('rejects user_choice and hidden-payment tiers', () => {
		expect(quickBuyEligible(makeTier({ seat_assignment_mode: 'user_choice' }))).toBe(false);
		expect(quickBuyEligible(makeTier({ payment_method: 'hidden' }))).toBe(false);
	});
});

describe('EventCart', () => {
	it('adds, updates, and removes groups via setQuantity', () => {
		const cart = new EventCart(noLimits);
		const tier = makeTier();
		cart.setQuantity(tier, 2);
		expect(cart.totalPlaces).toBe(2);
		expect(cart.groupFor(tier.id)?.quantity).toBe(2);
		cart.setQuantity(tier, 3);
		expect(cart.quantityFor(tier.id)).toBe(3);
		cart.setQuantity(tier, 0);
		expect(cart.isEmpty).toBe(true);
	});
	it('caps quantity at min(total_available, per-tier remaining, 50)', () => {
		const tier = makeTier({ total_available: 4 });
		const cart = new EventCart({
			remainingFor: () => ({ tier_id: tier.id, remaining: 3, sold_out: false, can_purchase: true }),
			eventRemaining: () => null
		});
		expect(cart.maxQuantity(tier)).toBe(3);
		cart.setQuantity(tier, 10);
		expect(cart.quantityFor(tier.id)).toBe(3);
		expect(cart.maxQuantity(makeTier({ total_available: null }))).toBe(MAX_TICKETS_PER_GROUP);
	});
	it('falls back to tier.max_tickets_per_user when my-status has no per-tier info (first-time buyer, eligibility shape)', () => {
		const cart = new EventCart(noLimits); // remainingFor always undefined
		expect(cart.maxQuantity(makeTier({ max_tickets_per_user: 2 }))).toBe(2);
		// info present with remaining: null means UNLIMITED — no fallback
		const unlimited = makeTier({ max_tickets_per_user: 2 });
		const cart2 = new EventCart({
			remainingFor: () => ({
				tier_id: unlimited.id,
				remaining: null,
				sold_out: false,
				can_purchase: true
			}),
			eventRemaining: () => null
		});
		expect(cart2.maxQuantity(unlimited)).toBe(MAX_TICKETS_PER_GROUP);
	});
	it('shares the event budget across tiers (BE #901)', () => {
		const cart = new EventCart({ remainingFor: () => undefined, eventRemaining: () => 3 });
		const a = makeTier();
		const b = makeTier();
		cart.setQuantity(a, 2);
		expect(cart.maxQuantity(b)).toBe(1); // 3 − 2 already in cart
		expect(cart.maxQuantity(a)).toBe(3); // own quantity doesn't double-count
	});
	it('falls back to eventMaxTicketsPerUser when guest-shaped deps carry no per-tier/event-remaining info (#853 PR 4)', () => {
		const cart = new EventCart({
			remainingFor: () => undefined,
			eventRemaining: () => null,
			eventMaxTicketsPerUser: () => 3
		});
		expect(cart.maxQuantity(makeTier({ total_available: 10 }))).toBe(3);
	});
	it('eventMaxTicketsPerUser is a shared budget: other groups consume it (#863 review)', () => {
		// The guest path has no my-status `event_remaining` (that term does its
		// own cross-group subtraction), so the fallback must subtract too — or
		// a cap of 3 allows 3 per TIER and checkout rejects the cart.
		const cart = new EventCart({
			remainingFor: () => undefined,
			eventRemaining: () => null,
			eventMaxTicketsPerUser: () => 3
		});
		const a = makeTier({ total_available: 10 });
		const b = makeTier({ total_available: 10 });
		cart.setQuantity(a, 2);
		expect(cart.maxQuantity(b)).toBe(1); // 3 − 2 already in cart
		expect(cart.maxQuantity(a)).toBe(3); // own quantity doesn't double-count
	});
	it('an absent eventMaxTicketsPerUser dep leaves maxQuantity unchanged (optional dep)', () => {
		const cart = new EventCart(noLimits);
		expect(cart.maxQuantity(makeTier({ total_available: 10 }))).toBe(10);
	});
	it('blocks mixed currency and mixed payment method', () => {
		const cart = new EventCart(noLimits);
		cart.setQuantity(makeTier({ currency: 'EUR', payment_method: 'online' }), 1);
		expect(cart.joinBlock(makeTier({ currency: 'USD' }))).toBe('currency');
		expect(cart.joinBlock(makeTier({ payment_method: 'at_the_door' }))).toBe('payment_method');
		expect(cart.joinBlock(makeTier())).toBe(null);
		const blocked = makeTier({ currency: 'USD' });
		cart.setQuantity(blocked, 2);
		expect(cart.groupFor(blocked.id)).toBeUndefined(); // setQuantity refuses blocked tiers
	});
	it('clear() empties the cart', () => {
		const cart = new EventCart(noLimits);
		cart.setQuantity(makeTier(), 2);
		cart.clear();
		expect(cart.isEmpty).toBe(true);
	});

	describe('needsSheet', () => {
		it('is false for an empty cart or all-flat groups regardless of requireTicketNames', () => {
			const cart = new EventCart(noLimits);
			expect(cart.needsSheet(false)).toBe(false);
			expect(cart.needsSheet(true)).toBe(false);
			cart.setQuantity(makeTier(), 2);
			expect(cart.needsSheet(false)).toBe(false);
		});
		it('is true when requireTicketNames is set and any group exists', () => {
			const cart = new EventCart(noLimits);
			cart.setQuantity(makeTier(), 1);
			expect(cart.needsSheet(true)).toBe(true);
		});
		it('is true when a pwyc group joins, even with requireTicketNames false', () => {
			const cart = new EventCart(noLimits);
			cart.setQuantity(makeTier(), 1);
			cart.setQuantity(makeTier({ price_type: 'pwyc' }), 1);
			expect(cart.needsSheet(false)).toBe(true);
		});
		it('is true when a best_available group joins, even with requireTicketNames false', () => {
			const cart = new EventCart(noLimits);
			cart.setQuantity(makeTier({ seat_assignment_mode: 'best_available' }), 1);
			expect(cart.needsSheet(false)).toBe(true);
		});
		it('is true for a guest with a flat group even when nothing else would force the sheet (#853 PR 4)', () => {
			const cart = new EventCart(noLimits);
			cart.setQuantity(makeTier(), 1);
			expect(cart.needsSheet(false, true)).toBe(true);
		});
		it('isGuest defaults to false, leaving existing call sites unaffected', () => {
			const cart = new EventCart(noLimits);
			cart.setQuantity(makeTier(), 1);
			expect(cart.needsSheet(false)).toBe(false);
		});
	});

	describe('setGuestName', () => {
		it('pads guestNames to quantity and writes the given index', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier();
			cart.setQuantity(tier, 3);
			cart.setGuestName(tier.id, 1, 'Ada Lovelace');
			expect(cart.groupFor(tier.id)?.guestNames).toEqual(['', 'Ada Lovelace', '']);
		});
		it('is a no-op for an unknown tierId', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier();
			cart.setQuantity(tier, 2);
			cart.setGuestName('does-not-exist', 0, 'Nope');
			expect(cart.groupFor(tier.id)?.guestNames).toEqual([]);
		});
	});

	describe('setPwycAmount', () => {
		it('writes the pwyc amount on the matching group', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier({ price_type: 'pwyc' });
			cart.setQuantity(tier, 1);
			cart.setPwycAmount(tier.id, '15.00');
			expect(cart.groupFor(tier.id)?.pwycAmount).toBe('15.00');
			cart.setPwycAmount(tier.id, null);
			expect(cart.groupFor(tier.id)?.pwycAmount).toBe(null);
		});
		it('is a no-op for an unknown tierId', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier();
			cart.setQuantity(tier, 1);
			cart.setPwycAmount('does-not-exist', '9.00');
			expect(cart.groupFor(tier.id)?.pwycAmount).toBe(null);
		});
	});

	describe('setSeatIds', () => {
		it('creates a user_choice group with quantity = seatIds.length', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier({ seat_assignment_mode: 'user_choice' });
			cart.setSeatIds(tier, ['seat-1', 'seat-2']);
			expect(cart.groupFor(tier.id)?.seatIds).toEqual(['seat-1', 'seat-2']);
			expect(cart.groupFor(tier.id)?.quantity).toBe(2);
		});
		it('updates seatIds and quantity on an existing group', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier({ seat_assignment_mode: 'user_choice' });
			cart.setSeatIds(tier, ['seat-1']);
			cart.setSeatIds(tier, ['seat-1', 'seat-2', 'seat-3']);
			expect(cart.groupFor(tier.id)?.seatIds).toEqual(['seat-1', 'seat-2', 'seat-3']);
			expect(cart.groupFor(tier.id)?.quantity).toBe(3);
		});
		it('keeps each person at their seat, and gives a new seat to who lost one', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier({ seat_assignment_mode: 'user_choice' });
			const bob = { fullName: 'Bob Stone', email: 'bob@example.org' };
			const cyd = { fullName: 'Cyd Lane', email: 'cyd@example.org' };
			const nobody = { fullName: '', email: '' };
			const names = () => cart.groupFor(tier.id)?.persons.map((p) => p.fullName);
			cart.setSeatIds(tier, ['s1', 's2', 's3']);
			cart.setPerson(tier.id, 1, bob);
			cart.setPerson(tier.id, 2, cyd);

			// Bob's seat goes: Cyd stays on s3. The next new seat is Bob's.
			cart.setSeatIds(tier, ['s1', 's3']);
			expect(cart.groupFor(tier.id)?.persons.slice(0, 2)).toEqual([nobody, cyd]);
			cart.setSeatIds(tier, ['s1', 's3', 's4']);
			expect(names()).toEqual(['', 'Cyd Lane', 'Bob Stone']);

			// The buyer's own seat goes: the buyer takes the first one, and nobody is lost.
			cart.setSeatIds(tier, ['s3', 's4']);
			expect(names()?.slice(0, 2)).toEqual(['', 'Bob Stone']);
			cart.setSeatIds(tier, ['s3', 's4', 's5']);
			expect(names()).toEqual(['', 'Bob Stone', 'Cyd Lane']);

			// Without an own ticket the first seat has a person too.
			cart.setOwnTicket(tier.id, false);
			cart.setPerson(tier.id, 0, { fullName: 'Dan Neri', email: 'dan@example.org' });
			cart.setSeatIds(tier, ['s4', 's5']);
			expect(names()?.slice(0, 2)).toEqual(['Bob Stone', 'Cyd Lane']);
		});
		it('removes the group when seatIds becomes empty', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier({ seat_assignment_mode: 'user_choice' });
			cart.setSeatIds(tier, ['seat-1']);
			cart.setSeatIds(tier, []);
			expect(cart.groupFor(tier.id)).toBeUndefined();
		});
		it('respects joinBlock when creating a group, like setQuantity', () => {
			const cart = new EventCart(noLimits);
			cart.setQuantity(makeTier({ currency: 'EUR', payment_method: 'online' }), 1);
			const blocked = makeTier({ seat_assignment_mode: 'user_choice', currency: 'USD' });
			cart.setSeatIds(blocked, ['seat-1']);
			expect(cart.groupFor(blocked.id)).toBeUndefined();
		});
	});

	describe('setQuantity on user_choice tiers', () => {
		it('is a no-op on an existing user_choice group (the seat picker owns quantity)', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier({ seat_assignment_mode: 'user_choice' });
			cart.setSeatIds(tier, ['seat-1', 'seat-2']);
			cart.setQuantity(tier, 5);
			expect(cart.quantityFor(tier.id)).toBe(2);
		});
		it('does not create a user_choice group', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier({ seat_assignment_mode: 'user_choice' });
			cart.setQuantity(tier, 2);
			expect(cart.groupFor(tier.id)).toBeUndefined();
		});
	});

	describe('setZone', () => {
		it('writes priceCategoryId on the matching group', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier();
			cart.setQuantity(tier, 1);
			cart.setZone(tier.id, 'cat-1');
			expect(cart.groupFor(tier.id)?.priceCategoryId).toBe('cat-1');
			cart.setZone(tier.id, null);
			expect(cart.groupFor(tier.id)?.priceCategoryId).toBe(null);
		});
		it('is a no-op for an unknown tierId', () => {
			const cart = new EventCart(noLimits);
			cart.setZone('does-not-exist', 'cat-1');
			expect(cart.isEmpty).toBe(true);
		});
	});

	describe('setAccessible', () => {
		it('writes accessibleRequired on the matching group', () => {
			const cart = new EventCart(noLimits);
			const tier = makeTier();
			cart.setQuantity(tier, 1);
			cart.setAccessible(tier.id, true);
			expect(cart.groupFor(tier.id)?.accessibleRequired).toBe(true);
		});
		it('is a no-op for an unknown tierId', () => {
			const cart = new EventCart(noLimits);
			cart.setAccessible('does-not-exist', true);
			expect(cart.isEmpty).toBe(true);
		});
	});

	describe('userChoiceGroups / bestAvailableGroups', () => {
		it('filters groups by seat_assignment_mode', () => {
			const cart = new EventCart(noLimits);
			const flat = makeTier();
			const ba = makeTier({ seat_assignment_mode: 'best_available' });
			const uc = makeTier({ seat_assignment_mode: 'user_choice' });
			cart.setQuantity(flat, 1);
			cart.setQuantity(ba, 1);
			cart.setSeatIds(uc, ['seat-1']);
			expect(cart.userChoiceGroups.map((g) => g.tier.id)).toEqual([uc.id]);
			expect(cart.bestAvailableGroups.map((g) => g.tier.id)).toEqual([ba.id]);
		});
	});
});

describe('group tickets (people_per_ticket)', () => {
	const rem = (tier: TierSchemaWithId, remaining: number | null) => ({
		remainingFor: () => ({ tier_id: tier.id, remaining, sold_out: false, can_purchase: true }),
		eventRemaining: () => null
	});

	it('N=1 keeps today numbers', () => {
		const cart = new EventCart({ ...noLimits, eventMaxTicketsPerUser: () => 5 });
		expect(cart.maxQuantity(makeTier())).toBe(5);
	});
	it('floors the event per-user cap in places: 5 places, N=2 -> 2 groups', () => {
		const cart = new EventCart({ ...noLimits, eventMaxTicketsPerUser: () => 5 });
		expect(cart.maxQuantity(makeTier({ people_per_ticket: 2 }))).toBe(2);
	});
	it('floors my-status remaining (places): 3 places, N=2 -> 1 group', () => {
		const tier = makeTier({ people_per_ticket: 2 });
		expect(new EventCart(rem(tier, 3)).maxQuantity(tier)).toBe(1);
	});
	it('floors total_available (places): 3, N=2 -> 1', () => {
		const tier = makeTier({ people_per_ticket: 2, total_available: 3 });
		expect(new EventCart(noLimits).maxQuantity(tier)).toBe(1);
	});
	it('guest fallback max_tickets_per_user counts groups: 2 groups of 3', () => {
		const tier = makeTier({ people_per_ticket: 3, max_tickets_per_user: 2 });
		expect(new EventCart(noLimits).maxQuantity(tier)).toBe(2);
	});
	it('caps at MAX_TICKETS_PER_GROUP places: 50 / 3 -> 16', () => {
		const tier = makeTier({ people_per_ticket: 3, total_available: null });
		expect(new EventCart(noLimits).maxQuantity(tier)).toBe(16);
	});
	it("other groups' places consume the shared event budget", () => {
		const cart = new EventCart({ ...noLimits, eventRemaining: () => 7 });
		const group = makeTier({ people_per_ticket: 2 });
		const single = makeTier();
		cart.setQuantity(single, 3); // 3 places
		expect(cart.maxQuantity(group)).toBe(2); // (7-3)/2
		cart.setQuantity(group, 2); // 4 places
		expect(cart.maxQuantity(single)).toBe(3); // 7-4
		expect(cart.maxQuantity(group)).toBe(2); // own places not subtracted
	});
	it('totalPlaces sums places; quantity stays groups', () => {
		const cart = new EventCart(noLimits);
		const group = makeTier({ people_per_ticket: 4 });
		cart.setQuantity(group, 2);
		cart.setQuantity(makeTier(), 1);
		expect(cart.groupFor(group.id)?.quantity).toBe(2);
		expect(cart.totalPlaces).toBe(9);
	});
	it('needsSheet when a group tier requires guest names', () => {
		const cart = new EventCart(noLimits);
		cart.setQuantity(makeTier({ people_per_ticket: 2, require_guest_names: true }), 1);
		expect(cart.needsSheet(false)).toBe(true);
		const plain = new EventCart(noLimits);
		plain.setQuantity(makeTier({ people_per_ticket: 2 }), 1);
		expect(plain.needsSheet(false)).toBe(false);
		const single = new EventCart(noLimits);
		single.setQuantity(makeTier({ require_guest_names: true }), 1);
		expect(single.needsSheet(false)).toBe(false);
	});
	it('setGuestName pads to places (per person)', () => {
		const cart = new EventCart(noLimits);
		const tier = makeTier({ people_per_ticket: 3 });
		cart.setQuantity(tier, 2);
		cart.setGuestName(tier.id, 5, 'Zed');
		expect(cart.groupFor(tier.id)?.guestNames).toEqual(['', '', '', '', '', 'Zed']);
	});
});

describe('EventCart: a waived ticket is alone in the cart (#1597)', () => {
	const waived = () => makeTier({ capacity_waived: true, total_available: 1 });

	it.each([
		['a waived tier after another tier', makeTier(), waived()],
		['another tier after a waived tier', waived(), makeTier()]
	])('refuses %s', (_name, first, second) => {
		const cart = new EventCart(noLimits);
		cart.setQuantity(first, 1);
		expect(cart.joinBlock(second)).toBe('one_ticket');
		cart.setQuantity(second, 1);
		cart.setSeatIds({ ...second, seat_assignment_mode: 'user_choice' }, ['s1']);
		expect(cart.groups.map((g) => g.tier.id)).toEqual([first.id]);
	});

	it('reports one_ticket before a payment or currency mix', () => {
		const cart = new EventCart(noLimits);
		cart.setQuantity(makeTier(), 1);
		const other = { ...waived(), currency: 'USD', payment_method: 'free' as const };
		expect(cart.joinBlock(other)).toBe('one_ticket');
	});

	it('allows the waived tier itself, at most once', () => {
		const cart = new EventCart(noLimits);
		const tier = waived();
		cart.setQuantity(tier, 3);
		expect(cart.quantityFor(tier.id)).toBe(1);
		expect(cart.joinBlock(tier)).toBe(null);
	});
});

describe('EventCart: the note', () => {
	const cartWith = (acceptsNotes?: () => boolean) => {
		const cart = new EventCart({ ...noLimits, acceptsNotes });
		const tier = makeTier();
		cart.setQuantity(tier, 1);
		return { cart, tier };
	};

	it('has the limit of the API', () => {
		expect(TICKET_NOTE_MAX_LENGTH).toBe(200);
	});

	it('is not accepted by default, so it is not sent and "Buy" stays direct', () => {
		const { cart } = cartWith();
		cart.note = 'hello';
		expect(cart.acceptsNotes).toBe(false);
		expect(cart.noteToSend).toBe('');
		expect(cart.needsSheet(false)).toBe(false);
	});

	it('needs the sheet and sends the trimmed note when the event accepts notes', () => {
		const { cart } = cartWith(() => true);
		expect(cart.needsSheet(false)).toBe(true);
		cart.note = '  hello  ';
		expect(cart.noteToSend).toBe('hello');
	});

	it.each([
		['clear()', (cart: EventCart) => cart.clear()],
		['the last group goes to 0', (cart: EventCart) => cart.setQuantity(cart.groups[0].tier, 0)],
		['removeWhere()', (cart: EventCart) => void cart.removeWhere(() => true)]
	])('is cleared with the cart: %s', (_name, empty) => {
		const { cart } = cartWith(() => true);
		cart.note = 'hello';
		empty(cart);
		expect(cart.note).toBe('');
	});

	it('stays while the cart still has a group', () => {
		const { cart, tier } = cartWith(() => true);
		cart.setQuantity(makeTier(), 1);
		cart.note = 'hello';
		cart.setQuantity(tier, 0);
		expect(cart.note).toBe('hello');
	});
});
