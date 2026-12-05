import * as m from '$lib/paraglide/messages.js';
import { isValidMapEmbedInput } from '$lib/utils/maps';

/** Validate the Details step: a city is required and a map embed must be well formed (#1367). */
export function validateDetailsFields(
	formData: {
		venue_id?: string | null;
		city_id?: string | number | null;
		location_maps_embed?: string | null;
	},
	initialMapsEmbed?: string | null
): Record<string, string> {
	const errors: Record<string, string> = {};
	if (!formData.city_id) {
		errors.city_id = m['eventWizard.error_cityRequired']();
	}
	// A stored value the user did not touch is never blocked: the API accepts embeds the
	// allow-list rejects, so an old event must stay editable.
	const untouched = (formData.location_maps_embed || null) === (initialMapsEmbed || null);
	// With a venue selected, the venue's embed is the one shown (#1266); a leftover event-level
	// value has no visible field, so it must not block the save.
	if (!formData.venue_id && !untouched && !isValidMapEmbedInput(formData.location_maps_embed)) {
		errors.location_maps_embed = m['locationSection.mapsEmbedInvalid']();
	}
	return errors;
}
