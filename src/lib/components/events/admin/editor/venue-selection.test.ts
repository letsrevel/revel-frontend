import { describe, it, expect } from 'vitest';
import type { VenueDetailSchema } from '$lib/api/generated/types.gen';
import { applyVenue } from './venue-selection';

const venue = {
	id: 'v1',
	address: '1 Public St',
	city: { id: 7, name: 'Rome' }
} as unknown as VenueDetailSchema;

describe('applyVenue', () => {
	it('copies the venue address and city', () => {
		expect(applyVenue({ venue_id: null, city_id: null, address: null }, venue)).toEqual({
			venue_id: 'v1',
			city_id: 7,
			address: '1 Public St'
		});
	});

	it('clears venue, city and address when the venue is cleared', () => {
		expect(applyVenue({ venue_id: 'v1', city_id: 7, address: '1 Public St' }, null)).toEqual({
			venue_id: null,
			city_id: null,
			address: null
		});
	});
});
