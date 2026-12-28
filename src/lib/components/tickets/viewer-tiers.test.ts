import { describe, it, expect } from 'vitest';
import { viewerTiers } from './viewer-tiers';
import type { TierRemainingTicketsSchema } from '$lib/api/generated/types.gen';
import type { TierSchemaWithId } from '$lib/types/tickets';

function tier(overrides: Partial<TierSchemaWithId> = {}): TierSchemaWithId {
	return { id: 't', name: 'GA', total_available: 0, ...overrides } as TierSchemaWithId;
}
const mine = (extra: Partial<TierRemainingTicketsSchema> = {}): TierRemainingTicketsSchema => ({
	tier_id: 't',
	remaining: 1,
	sold_out: false,
	can_purchase: true,
	...extra
});
const correct = (input: TierSchemaWithId, remaining?: TierRemainingTicketsSchema[]) =>
	viewerTiers([input], remaining)[0];

describe('viewerTiers: capacity_waived', () => {
	it('offers one ticket on a sold-out tier', () => {
		expect(correct(tier({ capacity_waived: true })).total_available).toBe(1);
	});

	it('offers one ticket when the event hides its capacity', () => {
		const result = correct(tier({ capacity_waived: true, total_available: null }));
		expect(result.total_available).toBe(1);
	});

	it('offers one group, counted in places, on a group tier', () => {
		const result = correct(
			tier({ capacity_waived: true, people_per_ticket: 4, groups_available: 0 })
		);
		expect(result.total_available).toBe(4);
		expect(result.groups_available).toBe(1);
	});

	it('wins over the my-status number', () => {
		expect(correct(tier({ capacity_waived: true }), [mine({ remaining: 5 })]).total_available).toBe(
			1
		);
	});
});

describe('viewerTiers: number from my-status', () => {
	it('replaces 0 with the places my-status offers', () => {
		expect(correct(tier(), [mine({ remaining: 2 })]).total_available).toBe(2);
	});

	it('counts whole groups on a group tier', () => {
		const result = correct(tier({ people_per_ticket: 2, groups_available: 0 }), [
			mine({ remaining: 5 })
		]);
		expect(result.total_available).toBe(5);
		expect(result.groups_available).toBe(2);
	});

	it.each<[string, TierRemainingTicketsSchema[] | undefined]>([
		['no my-status', undefined],
		['another tier', [mine({ tier_id: 'other' })]],
		['sold out', [mine({ sold_out: true })]],
		['cannot purchase', [mine({ can_purchase: false })]],
		['unlimited (null)', [mine({ remaining: null })]],
		['nothing remaining', [mine({ remaining: 0 })]]
	])('keeps a sold-out tier sold out: %s', (_name, remaining) => {
		const input = tier();
		expect(correct(input, remaining)).toBe(input);
	});

	it.each([null, 7])('leaves total_available %s unchanged', (total_available) => {
		const input = tier({ total_available });
		expect(correct(input, [mine({ remaining: 2 })])).toBe(input);
	});
});
