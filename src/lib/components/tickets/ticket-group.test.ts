import { describe, it, expect } from 'vitest';
import {
	groupMemberNames,
	groupSizeOf,
	needsPwycPrice,
	pwycPrefill,
	tierSoldOut
} from './ticket-group';

describe('groupSizeOf', () => {
	it('returns the size of a group ticket', () => {
		expect(groupSizeOf({ group_size: 3 })).toBe(3);
	});

	it('is null for a single ticket', () => {
		expect(groupSizeOf({ group_size: null })).toBeNull();
		expect(groupSizeOf({ group_size: 1 })).toBeNull();
		expect(groupSizeOf({})).toBeNull();
		expect(groupSizeOf(null)).toBeNull();
	});
});

describe('groupMemberNames', () => {
	it('lists the other people in order, skipping empty names', () => {
		expect(
			groupMemberNames({
				group_members: [
					{ id: 'a', guest_name: 'Ben' },
					{ id: 'b', guest_name: '' },
					{ id: 'c', guest_name: 'Carla' }
				]
			})
		).toEqual(['Ben', 'Carla']);
	});

	it('is empty for a single ticket', () => {
		expect(groupMemberNames({})).toEqual([]);
		expect(groupMemberNames(undefined)).toEqual([]);
	});
});

describe('needsPwycPrice', () => {
	it('is true for a PWYC tier paid offline or at the door', () => {
		expect(needsPwycPrice({ tier: { price_type: 'pwyc', payment_method: 'offline' } })).toBe(true);
		expect(needsPwycPrice({ tier: { price_type: 'pwyc', payment_method: 'at_the_door' } })).toBe(
			true
		);
	});

	it('is false for online PWYC and fixed prices', () => {
		expect(needsPwycPrice({ tier: { price_type: 'pwyc', payment_method: 'online' } })).toBe(false);
		expect(needsPwycPrice({ tier: { price_type: 'fixed', payment_method: 'offline' } })).toBe(
			false
		);
	});
});

describe('pwycPrefill', () => {
	it('uses the recorded price first', () => {
		expect(pwycPrefill({ price_paid: '45.00', tier: { pwyc_min: '5.00' } })).toBe('45.00');
	});

	it('falls back to the tier minimum, the same for a group ticket', () => {
		expect(pwycPrefill({ tier: { pwyc_min: '5.00' } })).toBe('5.00');
		expect(pwycPrefill({ price_paid: null, tier: { pwyc_min: '5.00' } })).toBe('5.00');
	});

	it('is empty with neither', () => {
		expect(pwycPrefill({ tier: {} })).toBe('');
		expect(pwycPrefill(null)).toBe('');
	});
});

describe('tierSoldOut', () => {
	it('counts a group tier in whole groups', () => {
		// 1 place left over is not a group of 2.
		expect(tierSoldOut({ people_per_ticket: 2, groups_available: 0, total_available: 1 })).toBe(
			true
		);
		expect(tierSoldOut({ people_per_ticket: 2, groups_available: 1, total_available: 2 })).toBe(
			false
		);
	});

	it('falls back to total_available for single tiers and unknown group stock', () => {
		expect(tierSoldOut({ total_available: 0 })).toBe(true);
		expect(tierSoldOut({ total_available: null })).toBe(false);
		expect(tierSoldOut({ people_per_ticket: 2, groups_available: null, total_available: 0 })).toBe(
			true
		);
	});
});
