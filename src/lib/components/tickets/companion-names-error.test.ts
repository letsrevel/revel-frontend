import { describe, it, expect } from 'vitest';
import type { CartGroup } from './cart.svelte';
import { companionNamesFailing } from './companion-names-error';
import type { TierSchemaWithId } from '$lib/types/tickets';

function group(over: Partial<TierSchemaWithId>, guestNames: string[]): CartGroup {
	return {
		tier: { id: 't', name: 'T', price: '10', ...over } as TierSchemaWithId,
		quantity: 1,
		guestNames,
		pwycAmount: null,
		priceCategoryId: null,
		accessibleRequired: false,
		seatIds: []
	};
}

describe('companionNamesFailing', () => {
	it('is true when a companion name is missing in a group tier', () => {
		const g = group({ people_per_ticket: 2, require_guest_names: true }, ['Ann', '']);
		expect(companionNamesFailing([g], false)).toBe(true);
	});
	it('is false when the lead name is the missing one on a normal tier', () => {
		expect(companionNamesFailing([group({}, [''])], true)).toBe(false);
	});
	it('is false when nothing fails', () => {
		const g = group({ people_per_ticket: 2, require_guest_names: true }, ['Ann', 'Bob']);
		expect(companionNamesFailing([g], false)).toBe(false);
	});
});
