<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import AdminWarningList from '$lib/components/admin-warnings/AdminWarningList.svelte';
	import { compactWarnings, withFix } from '$lib/utils/admin-warnings/types';
	import {
		checkInAfterEndWarning,
		guestFullProfileWarning,
		guestNeedsInvitationWarning,
		invitationRequestsIgnoredWarning,
		invitationRequestsOffWarning,
		rsvpOnTicketedWarning
	} from '$lib/utils/admin-warnings/event';
	import type { EventDetailSchema, EventType, Visibility } from '$lib/api/generated/types.gen';
	import type { TemplateFlagKey } from './template-edit-fields';

	interface Props {
		/** Stored template: source of the fields this dialog cannot edit. */
		original: EventDetailSchema;
		visibility: Visibility;
		eventType: EventType;
		flags: Record<TemplateFlagKey, boolean>;
		leadMinutes: number;
		class?: string;
	}

	const { original, visibility, eventType, flags, leadMinutes, class: className }: Props = $props();

	// No B4: it needs a saved `open` status, and this dialog edits a template draft.
	// B5b uses the event type only: the dialog does not load the series' questionnaires.
	const warnings = $derived.by(() => {
		const access = {
			visibility,
			event_type: eventType,
			accept_invitation_requests: flags.accept_invitation_requests
		};
		const guest = {
			can_attend_without_login: flags.can_attend_without_login,
			accept_guest_questionnaires: flags.accept_guest_questionnaires,
			requires_full_profile: flags.requires_full_profile,
			event_type: eventType
		};
		const deadlines = {
			is_open_ended: flags.is_open_ended,
			start: original.start,
			end: original.end,
			check_in_starts_at: original.check_in_starts_at,
			check_in_ends_at: original.check_in_ends_at,
			check_in_lead_minutes: leadMinutes,
			rsvp_before: original.rsvp_before,
			requires_ticket: original.requires_ticket
		};
		const b1 = invitationRequestsOffWarning(access);
		const b2 = invitationRequestsIgnoredWarning(access);
		const b5a = guestFullProfileWarning(guest);
		const b5b = guestNeedsInvitationWarning(guest);
		const checkIn = original.requires_ticket ? checkInAfterEndWarning(deadlines) : null;
		return compactWarnings([
			b1 &&
				withFix(b1, 'template-flag-accept_invitation_requests', () =>
					m['adminWarnings.fixAllowInvitationRequests']()
				),
			b2 && withFix(b2, 'template-event-type', () => m['adminWarnings.fixEventType']()),
			b5a &&
				withFix(b5a, 'template-flag-requires_full_profile', () =>
					m['adminWarnings.fixRequireFullProfile']()
				),
			b5b &&
				withFix(b5b, 'template-flag-can_attend_without_login', () =>
					m['adminWarnings.fixGuestAttendance']()
				),
			// The lead select is not rendered when the template has an exact opening time.
			checkIn &&
				(original.check_in_starts_at
					? checkIn
					: withFix(checkIn, 'template-check-in-lead', () => m['adminWarnings.fixCheckIn']())),
			// No fix: the RSVP deadline is locked in this dialog.
			rsvpOnTicketedWarning(deadlines)
		]);
	});
</script>

<AdminWarningList {warnings} class={className} />
