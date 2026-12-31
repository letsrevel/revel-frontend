import type {
	EventDetailSchema,
	EventType,
	TemplateEditSchema,
	Visibility
} from '$lib/api/generated/types.gen';
import {
	diffVisibilitySettings,
	type ResolvedVisibilitySettings
} from '$lib/utils/event-visibility';
import {
	checkboxesChanged,
	checkboxesPayload,
	type CheckboxRow
} from '$lib/components/events/admin/checkbox-draft';
import { toWholePositiveOrNull, type TemplateFlagKey } from './template-edit-fields';

/** The editable values of TemplateEditDialog, as the form holds them. */
export interface TemplateEditFormValues {
	name: string;
	description: string;
	invitationMessage: string;
	eventType: EventType;
	visibility: Visibility;
	address: string;
	maxAttendees: number | null;
	maxTicketsPerUser: number | null;
	checkInLeadMinutes: number;
	flags: Record<TemplateFlagKey, boolean>;
	visibilitySettings: ResolvedVisibilitySettings;
	checkboxes?: CheckboxRow[];
}

/**
 * Derived dirty-tracking. Only changed fields are included in the payload —
 * respects `additionalProperties=false` and keeps propagation traffic
 * scoped to what actually changed.
 */
export function buildTemplateEditDiff(
	original: EventDetailSchema,
	values: TemplateEditFormValues
): TemplateEditSchema {
	const { flags } = values;
	const d: TemplateEditSchema = {};
	const name = values.name.trim();
	const descriptionVal = values.description.trim() || null;
	const invitationVal = values.invitationMessage.trim() || null;
	const addressVal = values.address.trim() || null;
	const maxAttendeesNum = values.maxAttendees;
	const maxTicketsNum = toWholePositiveOrNull(values.maxTicketsPerUser);

	if (name !== original.name) d.name = name;
	if (descriptionVal !== (original.description ?? null)) d.description = descriptionVal;
	if (invitationVal !== (original.invitation_message ?? null)) d.invitation_message = invitationVal;
	if (values.eventType !== original.event_type) d.event_type = values.eventType;
	if (values.visibility !== original.visibility) d.visibility = values.visibility;
	if (addressVal !== (original.address ?? null)) d.address = addressVal;

	const origMax = typeof original.max_attendees === 'number' ? original.max_attendees : null;
	if (maxAttendeesNum !== origMax) d.max_attendees = maxAttendeesNum;
	// Compare the raw value: an untouched stored 0 stays out of the patch, a cleared 0 sends null.
	if (values.maxTicketsPerUser !== (original.max_tickets_per_user ?? null))
		d.max_tickets_per_user = maxTicketsNum;

	// Never null. A stored exact opening time wins over the lead, so the lead stays out then.
	if (!original.check_in_starts_at && values.checkInLeadMinutes !== original.check_in_lead_minutes)
		d.check_in_lead_minutes = values.checkInLeadMinutes;

	if (flags.waitlist_open !== !!original.waitlist_open) d.waitlist_open = flags.waitlist_open;
	if (flags.require_ticket_names !== !!original.require_ticket_names)
		d.require_ticket_names = flags.require_ticket_names;
	if (flags.requires_full_profile !== !!original.requires_full_profile)
		d.requires_full_profile = flags.requires_full_profile;
	if (flags.potluck_open !== !!original.potluck_open) d.potluck_open = flags.potluck_open;
	if (flags.accept_invitation_requests !== !!original.accept_invitation_requests)
		d.accept_invitation_requests = flags.accept_invitation_requests;
	if (flags.accept_rsvp_notes !== !!original.accept_rsvp_notes)
		d.accept_rsvp_notes = flags.accept_rsvp_notes;
	if (flags.can_attend_without_login !== !!original.can_attend_without_login)
		d.can_attend_without_login = flags.can_attend_without_login;
	// Guests can only answer questionnaires when they can attend without login.
	const acceptGuestQuestionnaires =
		flags.can_attend_without_login && flags.accept_guest_questionnaires;
	if (acceptGuestQuestionnaires !== !!original.accept_guest_questionnaires)
		d.accept_guest_questionnaires = acceptGuestQuestionnaires;
	if (flags.is_open_ended !== !!original.is_open_ended) d.is_open_ended = flags.is_open_ended;

	// Sub-key patch only. The backend merges `visibility_settings` toggle by
	// toggle, so an unchanged toggle is best left out entirely; an empty patch
	// omits the field rather than sending `{}` or `null`. (`TemplateEditSchema`
	// would accept `null` as "no change", but `EventEditSchema` 422s on it —
	// never emitting one keeps both paths honest.)
	const visibilityPatch = diffVisibilitySettings(
		original.visibility_settings,
		values.visibilitySettings
	);
	if (Object.keys(visibilityPatch).length > 0) d.visibility_settings = visibilityPatch;

	if (values.checkboxes && checkboxesChanged(values.checkboxes, original.checkboxes))
		d.checkboxes = checkboxesPayload(values.checkboxes);

	return d;
}
