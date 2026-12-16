import { describe, it, expect } from 'vitest';
import {
	buildPurchaseTicketItems,
	defaultGuestName,
	isSoleTicketCart,
	soleHolderPrefill
} from './purchase-items';

const base = {
	guestNames: ['Alice A', 'Bob B'],
	requireTicketNames: true,
	namesShown: true,
	defaultName: 'Buyer Name',
	heldSeatIds: [] as string[],
	useHeldSeats: false
};

describe('buildPurchaseTicketItems', () => {
	it('uses the typed names when names are required and shown', () => {
		expect(buildPurchaseTicketItems(base)).toEqual([
			{ guest_name: 'Alice A' },
			{ guest_name: 'Bob B' }
		]);
	});

	it('falls back to the default name for a hidden single-ticket input', () => {
		const items = buildPurchaseTicketItems({ ...base, guestNames: [''], namesShown: false });
		expect(items).toEqual([{ guest_name: 'Buyer Name' }]);
	});

	it('omits guest_name entirely when the event does not require names', () => {
		const items = buildPurchaseTicketItems({
			...base,
			requireTicketNames: false,
			namesShown: false
		});
		expect(items).toEqual([{}, {}]);
		expect('guest_name' in items[0]).toBe(false);
	});

	it('keeps one item per ticket and attaches held seats when names are off', () => {
		const items = buildPurchaseTicketItems({
			...base,
			requireTicketNames: false,
			namesShown: false,
			heldSeatIds: ['s1', 's2'],
			useHeldSeats: true
		});
		expect(items).toEqual([{ seat_id: 's1' }, { seat_id: 's2' }]);
	});

	it('attaches held seats alongside names when names are required', () => {
		const items = buildPurchaseTicketItems({
			...base,
			heldSeatIds: ['s1'],
			useHeldSeats: true
		});
		expect(items).toEqual([{ guest_name: 'Alice A', seat_id: 's1' }, { guest_name: 'Bob B' }]);
	});

	it('trims whitespace names', () => {
		const items = buildPurchaseTicketItems({ ...base, guestNames: ['  Alice  ', 'Bob'] });
		expect(items[0]).toEqual({ guest_name: 'Alice' });
	});

	// These two assert on JSON.stringify, not toEqual, ON PURPOSE: the checkout
	// mutations fingerprint their params with JSON.stringify, so KEY ORDER is part
	// of the contract. Assigning seat_id before guest_name would keep every
	// toEqual assertion green while changing the fingerprint — silently breaking
	// reservation resume for every seated checkout. Pin the serialized shape.
	it('serializes guest_name before seat_id (resume-fingerprint contract)', () => {
		expect(
			JSON.stringify(buildPurchaseTicketItems({ ...base, heldSeatIds: ['s1'], useHeldSeats: true }))
		).toBe('[{"guest_name":"Alice A","seat_id":"s1"},{"guest_name":"Bob B"}]');
	});

	it('serializes seat-only items stably when names are off (resume-fingerprint contract)', () => {
		expect(
			JSON.stringify(
				buildPurchaseTicketItems({
					...base,
					requireTicketNames: false,
					namesShown: false,
					heldSeatIds: ['s1', 's2'],
					useHeldSeats: true
				})
			)
		).toBe('[{"seat_id":"s1"},{"seat_id":"s2"}]');
	});
});

describe('defaultGuestName', () => {
	it('uses the trimmed profile name when there is one', () => {
		expect(defaultGuestName('  Alice A  ')).toBe('Alice A');
	});

	it('falls back to a non-empty placeholder without a profile name', () => {
		expect(defaultGuestName('   ').length).toBeGreaterThan(0);
	});
});

describe('soleHolderPrefill', () => {
	it('fills an empty field with the buyer name', () => {
		expect(soleHolderPrefill('', '', 'Ada Lovelace')).toBe('Ada Lovelace');
	});

	it('follows the buyer name while the field still holds its own prefill', () => {
		expect(soleHolderPrefill('Ada', 'Ada', 'Ada Lovelace')).toBe('Ada Lovelace');
	});

	it('never overwrites a name the buyer typed', () => {
		expect(soleHolderPrefill('Grace Hopper', 'Ada Lovelace', 'Ada Lovelace')).toBeNull();
	});

	it('is a no-op when the field already holds the buyer name', () => {
		expect(soleHolderPrefill('Ada Lovelace', 'Ada Lovelace', 'Ada Lovelace')).toBeNull();
	});
});

describe('buildPurchaseTicketItems group tickets', () => {
	it('chunks by peoplePerTicket: lead rule vs companion rule', () => {
		const items = buildPurchaseTicketItems({
			...base,
			guestNames: ['L1', 'C1', 'L2', 'C2'],
			peoplePerTicket: 2,
			requireGuestNames: false
		});
		expect(items).toEqual([{ guest_name: 'L1' }, {}, { guest_name: 'L2' }, {}]);
	});
	it('companion gets its trimmed name only with requireGuestNames, never the default', () => {
		const items = buildPurchaseTicketItems({
			...base,
			guestNames: ['', ' C '],
			namesShown: false,
			peoplePerTicket: 2,
			requireGuestNames: true
		});
		expect(items).toEqual([{ guest_name: 'Buyer Name' }, { guest_name: 'C' }]);
	});
});

describe('isSoleTicketCart', () => {
	it('is true for one line with quantity 1, whatever the group size', () => {
		expect(isSoleTicketCart([{ quantity: 1 }])).toBe(true);
	});

	it('is false for two tickets or two lines or an empty cart', () => {
		expect(isSoleTicketCart([{ quantity: 2 }])).toBe(false);
		expect(isSoleTicketCart([{ quantity: 1 }, { quantity: 1 }])).toBe(false);
		expect(isSoleTicketCart([])).toBe(false);
	});
});
