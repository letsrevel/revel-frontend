import type { VenueDetailSchema } from '$lib/api/generated/types.gen';

interface VenueFields {
	venue_id?: string | null;
	city_id?: number | null;
	address?: string | null;
}

/**
 * Form fields after (de)selecting a venue: a venue with a city also sets the
 * city, and its address is copied. Clearing the venue also clears the address,
 * and the city when it is the previous venue's city: those are the venue's copies
 * and must not stay behind as the event's own custom address. A city that did not
 * come from the venue (for example the organization default) is kept.
 */
export function applyVenue<T extends VenueFields>(
	form: T,
	venue: VenueDetailSchema | null,
	previous: VenueDetailSchema | null = null
): T {
	if (!venue) {
		const cityFromVenue = !!previous?.city && previous.city.id === form.city_id;
		return { ...form, venue_id: null, city_id: cityFromVenue ? null : form.city_id, address: null };
	}
	const address = venue.address || null;
	return venue.city
		? { ...form, venue_id: venue.id, city_id: venue.city.id, address }
		: { ...form, venue_id: venue.id, address };
}
