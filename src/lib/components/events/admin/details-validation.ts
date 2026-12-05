import * as m from '$lib/paraglide/messages.js';
import { isValidMapEmbedInput } from '$lib/utils/maps';

/** Validate the Details step: a city is required and a map embed must be well formed (#1367). */
export function validateDetailsFields(formData: {
	city_id?: string | number | null;
	location_maps_embed?: string | null;
}): Record<string, string> {
	const errors: Record<string, string> = {};
	if (!formData.city_id) {
		errors.city_id = m['eventWizard.error_cityRequired']();
	}
	if (!isValidMapEmbedInput(formData.location_maps_embed)) {
		errors.location_maps_embed = m['locationSection.mapsEmbedInvalid']();
	}
	return errors;
}
