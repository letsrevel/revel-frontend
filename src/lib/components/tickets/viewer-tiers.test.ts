import { describe, it, expect } from 'vitest';
import { viewerTiers } from './viewer-tiers';
import type { TierSchemaWithId } from '$lib/types/tickets';

function tier(overrides: Partial<TierSchemaWithId> = {}): TierSchemaWithId {
	return { id: 't', name: 'GA', total_available: 0, ...overrides } as TierSchemaWithId;
}
const correct = (input: TierSchemaWithId) => viewerTiers([input])[0];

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

	it.each([0, null, 7])(
		'leaves total_available %s unchanged without the flag',
		(total_available) => {
			const input = tier({ total_available, capacity_waived: false });
			expect(correct(input)).toBe(input);
		}
	);
});
