import type {
	CitySchema,
	EventDetailSchema,
	OrganizationRetrieveSchema
} from '$lib/api/generated/types.gen';
import { toDateTimeLocal } from '$lib/utils/datetime';
import { checkboxRowsFrom } from '../checkbox-draft';
import type { EditorFormData } from './types';

/** The editor's form state as first loaded: from the event, else the create defaults. */
export function initialEditorFormData({
	existingEvent,
	organization,
	orgCity,
	userCity
}: {
	existingEvent?: EventDetailSchema;
	organization: OrganizationRetrieveSchema;
	orgCity?: CitySchema | null;
	userCity?: CitySchema | null;
}): EditorFormData {
	return {
		id: existingEvent?.id,
		seats_held: existingEvent?.seats_held ?? 0,
		name: existingEvent?.name || '',
		start: toDateTimeLocal(existingEvent?.start) || '',
		end: toDateTimeLocal(existingEvent?.end) || '',
		is_open_ended: existingEvent?.is_open_ended ?? false,
		city_id: existingEvent?.city?.id || orgCity?.id || userCity?.id || null,
		visibility: existingEvent?.visibility || 'public',
		event_type: existingEvent?.event_type || 'public',
		requires_ticket: existingEvent?.requires_ticket || false,
		description: existingEvent?.description || '',
		address: existingEvent?.address || '',
		rsvp_before: toDateTimeLocal(existingEvent?.rsvp_before) || null,
		max_attendees: existingEvent?.max_attendees || undefined,
		// A saved null means "no limit" (#1410): keep it. Only a new event starts at 1.
		max_tickets_per_user: existingEvent ? (existingEvent.max_tickets_per_user ?? null) : 1,
		waitlist_open: existingEvent?.waitlist_open || false,
		invitation_message: existingEvent?.invitation_message || '',
		check_in_starts_at: toDateTimeLocal(existingEvent?.check_in_starts_at) || null,
		check_in_ends_at: toDateTimeLocal(existingEvent?.check_in_ends_at) || null,
		// Undefined on create: the payload omits it and the backend default applies.
		check_in_lead_minutes: existingEvent?.check_in_lead_minutes,
		potluck_open: existingEvent?.potluck_open || false,
		accept_invitation_requests: existingEvent?.accept_invitation_requests || false,
		accept_rsvp_notes: existingEvent?.accept_rsvp_notes || false,
		// Seeded from the server so an edit round-trips the organizer's real
		// disclosure choices. Left `undefined` on create, which omits the field
		// (see visibilitySettingsForWrite in event-payload.ts) — an unseeded
		// all-`true` default would silently re-disclose a hidden count.
		visibility_settings: existingEvent?.visibility_settings,
		apply_before: toDateTimeLocal(existingEvent?.apply_before) || null,
		can_attend_without_login: existingEvent?.can_attend_without_login || false,
		accept_guest_questionnaires: existingEvent?.accept_guest_questionnaires || false,
		// Backend default is `true`, so seed with `?? true` — not `|| false`.
		require_ticket_names: existingEvent?.require_ticket_names ?? true,
		requires_full_profile: existingEvent?.requires_full_profile || false,
		is_virtual: existingEvent?.is_virtual || false,
		vat_country_code: existingEvent?.vat_country_code || '',
		event_series_id: existingEvent?.event_series?.id || null,
		venue_id: existingEvent?.venue?.id || null,
		tags: existingEvent?.tags || [],
		logo: existingEvent?.logo || undefined,
		cover_art: existingEvent?.cover_art || undefined,
		organization_logo: organization.logo || undefined,
		organization_cover_art: organization.cover_art || undefined,
		location_maps_url: existingEvent?.location_maps_url || null,
		location_maps_embed: existingEvent?.location_maps_embed || null,
		// Undefined on create (and when the event carries no list): the payload omits it.
		checkbox_rows: existingEvent?.checkboxes && checkboxRowsFrom(existingEvent.checkboxes)
	};
}
