/** The buyer's checkboxes in the cart and in the checkout payload (#1610). */
import { describe, it, expect } from 'vitest';
import { EventCart } from './cart.svelte';
import {
	buildCartItems,
	buildCartCheckoutParams,
	buildGuestCartCheckoutParams,
	sentAnswersOf
} from './cart-payload';
import type { TierSchemaWithId } from '$lib/types/tickets';
import type { CheckboxSchema } from '$lib/api/generated/types.gen';

const box = (id: string, required = true): CheckboxSchema => ({ id, text: `Text ${id}`, required });

const tier = (id: string, checkboxes?: CheckboxSchema[]): TierSchemaWithId => ({
	id,
	event_id: 'event-1',
	name: `Tier ${id}`,
	price: '0.00',
	currency: 'EUR',
	total_available: null,
	seat_assignment_mode: 'none',
	payment_method: 'free',
	...(checkboxes ? { checkboxes } : {})
});

function makeCart(eventBoxes?: CheckboxSchema[]): EventCart {
	return new EventCart({
		remainingFor: () => undefined,
		eventRemaining: () => null,
		eventCheckboxes: () => eventBoxes
	});
}

const opts = { requireTicketNames: false, defaultName: 'Ada' };
const guest = { email: 'guest@example.com', firstName: 'Ada', lastName: 'Lovelace' };
const answers = (cart: EventCart) =>
	Object.entries(cart.eventTicks).map(([id, accepted]) => ({ id, accepted }));

describe('a cart without checkboxes', () => {
	it.each([undefined, []])('sends the same request as before (boxes: %j)', (none) => {
		const cart = makeCart(none);
		cart.setQuantity(tier('a', none), 1);
		const items = buildCartItems(cart.groups, opts);
		const before = [{ tier_id: 'a', tickets: [{}] }];

		const account = buildCartCheckoutParams(items, '', null, answers(cart));
		expect(account).toEqual({ items: before });
		expect(JSON.stringify(account)).toBe(JSON.stringify({ items: before }));

		const asGuest = buildGuestCartCheckoutParams(items, guest, '', null, undefined, []);
		const expected = {
			items: before,
			email: guest.email,
			first_name: 'Ada',
			last_name: 'Lovelace'
		};
		expect(asGuest).toEqual(expected);
		expect(JSON.stringify(asGuest)).toBe(JSON.stringify(expected));
		expect(sentAnswersOf(items, undefined)).toBeUndefined();
		expect(cart.needsSheet(false)).toBe(false);
	});
});

describe('the payload with checkboxes', () => {
	function filledCart() {
		const cart = makeCart([box('e1'), box('e2', false)]);
		cart.setQuantity(tier('a', [box('e1'), box('a2', false)]), 1);
		cart.setQuantity(tier('b', [box('b1')]), 1);
		cart.toggleEventCheckbox('e1', true);
		cart.toggleTierCheckbox('b', 'b1', true);
		return cart;
	}

	it('sends every shown box for an account and a guest, unticked ones as false', () => {
		const cart = filledCart();
		const items = buildCartItems(cart.groups, opts);
		const event = [
			{ id: 'e1', accepted: true },
			{ id: 'e2', accepted: false }
		];
		// The same id on the event and on tier "a" is a separate tick.
		expect(items.map((item) => item.checkboxes)).toEqual([
			[
				{ id: 'e1', accepted: false },
				{ id: 'a2', accepted: false }
			],
			[{ id: 'b1', accepted: true }]
		]);
		expect(buildCartCheckoutParams(items, '', null, event).checkboxes).toEqual(event);
		const asGuest = buildGuestCartCheckoutParams(items, guest, '', null, 'token', event);
		expect(asGuest.checkboxes).toEqual(event);
		expect(asGuest.items).toEqual(items);
		expect(sentAnswersOf(items, event)).toEqual({
			event: { e1: true, e2: false },
			tiers: { a: { e1: false, a2: false }, b: { b1: true } }
		});
	});

	it('sends the sent tick for a locked box', () => {
		const cart = makeCart();
		cart.setQuantity(tier('a', [box('a1'), box('a2')]), 1);
		cart.toggleTierCheckbox('a', 'a2', true);
		const [item] = buildCartItems(cart.groups, {
			...opts,
			locked: { event: {}, tiers: { a: { a1: true } } }
		});
		expect(item.checkboxes).toEqual([
			{ id: 'a1', accepted: true },
			{ id: 'a2', accepted: true }
		]);
	});

	it('opens the sheet for event boxes alone and for tier boxes alone', () => {
		const eventOnly = makeCart([box('e1', false)]);
		eventOnly.setQuantity(tier('a'), 1);
		expect(eventOnly.needsSheet(false)).toBe(true);
		const tierOnly = makeCart();
		tierOnly.setQuantity(tier('a', [box('a1', false)]), 1);
		expect(tierOnly.needsSheet(false)).toBe(true);
	});
});

describe('ticks in the cart', () => {
	const tierA = tier('a', [box('a1')]);
	const tierB = tier('b', [box('b1')]);

	function ticked() {
		const cart = makeCart([box('e1')]);
		cart.setQuantity(tierA, 1);
		cart.toggleEventCheckbox('e1', true);
		cart.toggleTierCheckbox('a', 'a1', true);
		return cart;
	}

	const routes: [string, (cart: EventCart) => void][] = [
		['setQuantity 0', (cart) => cart.setQuantity(tierA, 0)],
		['setSeatIds []', (cart) => cart.setSeatIds(tierA, [])],
		['removeWhere', (cart) => cart.removeWhere(() => true)],
		['clear (purchase done, sign-in)', (cart) => cart.clear()]
	];

	it.each(routes)('go when the cart empties by %s', (_name, empty) => {
		const cart = ticked();
		const epoch = cart.epoch;
		empty(cart);
		expect(cart.eventTicks).toEqual({});
		expect(cart.epoch).not.toBe(epoch);
		cart.setQuantity(tierA, 1);
		expect(cart.groups[0].checkboxTicks).toBeUndefined();
	});

	it('go with the removed group only, while another group stays', () => {
		const cart = ticked();
		cart.setQuantity(tierB, 1);
		cart.setQuantity(tierA, 0);
		expect(cart.eventTicks).toEqual({ e1: true });
		cart.setQuantity(tierA, 1);
		expect(cart.groupFor('a')?.checkboxTicks).toBeUndefined();
	});

	it('are all removed by a reload with untick', () => {
		const cart = ticked();
		cart.applyCheckboxes({ event: [box('e1')], tiers: { a: [box('a1')] } }, { untick: true });
		expect(cart.eventTicks).toEqual({});
		expect(cart.groups[0].checkboxTicks).toEqual({});
	});

	it('stay for unchanged texts only after a reload without untick, and none is added', () => {
		const cart = ticked();
		cart.setQuantity(tierB, 2);
		cart.setGuestName('b', 0, 'Grace');
		cart.applyCheckboxes(
			{ event: [box('e1'), box('e9')], tiers: { a: [box('a9')], b: [box('b1'), box('e1')] } },
			{ untick: false }
		);
		expect(cart.eventTicks).toEqual({ e1: true });
		expect(cart.groupFor('a')?.checkboxTicks).toEqual({});
		expect(cart.groupFor('b')?.checkboxTicks).toEqual({});
		expect(cart.groupFor('b')?.tier.checkboxes?.map((b) => b.id)).toEqual(['b1', 'e1']);
		expect(cart.quantityFor('b')).toBe(2);
		expect(cart.groupFor('b')?.guestNames[0]).toBe('Grace');
	});
});
