import { describe, it, expect } from 'vitest';
import type { CartGroup } from './cart.svelte';
import { namesErrorKind } from './companion-names-error';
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

describe('namesErrorKind', () => {
	it('is companions when a companion name is missing in a companion-names tier', () => {
		const g = group({ people_per_ticket: 2, require_guest_names: true }, ['Ann', '']);
		expect(namesErrorKind([g], false)).toBe('companions');
	});
	it('is leads when only lead names are asked in a group tier', () => {
		const g = group({ people_per_ticket: 2 }, ['']);
		expect(namesErrorKind([g], true)).toBe('leads');
	});
	it('is single for a normal tier', () => {
		expect(namesErrorKind([group({}, [''])], true)).toBe('single');
	});
	it('is single when nothing fails', () => {
		const g = group({ people_per_ticket: 2, require_guest_names: true }, ['Ann', 'Bob']);
		expect(namesErrorKind([g], false)).toBe('single');
	});
});
