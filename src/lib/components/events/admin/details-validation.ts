import * as m from '$lib/paraglide/messages.js';
import { isValidMapEmbedInput } from '$lib/utils/maps';
import { checkboxesValid, type CheckboxRow } from './checkbox-draft';

/** Validate the Details step: a city is required and a map embed must be well formed (#1367). */
export function validateDetailsFields(
	formData: {
		venue_id?: string | null;
		city_id?: string | number | null;
		location_maps_embed?: string | null;
		checkbox_rows?: CheckboxRow[];
	},
	initialMapsEmbed?: string | null
): Record<string, string> {
	const errors: Record<string, string> = {};
	if (!formData.city_id) {
		errors.city_id = m['eventWizard.error_cityRequired']();
	}
	const embedError = validateMapsEmbedField(formData, initialMapsEmbed);
	if (embedError) errors.location_maps_embed = embedError;
	if (formData.checkbox_rows && !checkboxesValid(formData.checkbox_rows)) {
		errors.checkboxes = m['eventWizard.error_fixValidation']();
	}
	return errors;
}

/** The map embed rule alone (#1367). Returns the message, or '' when the value can be saved. */
export function validateMapsEmbedField(
	formData: { venue_id?: string | null; location_maps_embed?: string | null },
	initialMapsEmbed?: string | null
): string {
	// A stored value the user did not touch is never blocked.
	const untouched = (formData.location_maps_embed || null) === (initialMapsEmbed || null);
	// With a venue selected, the venue's embed is the one shown (#1266); a leftover event-level
	// value has no visible field, so it must not block the save.
	if (!formData.venue_id && !untouched && !isValidMapEmbedInput(formData.location_maps_embed)) {
		return m['locationSection.mapsEmbedInvalid']();
	}
	return '';
}
