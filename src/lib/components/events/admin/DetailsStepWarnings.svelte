<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import AdminWarningList from '$lib/components/admin-warnings/AdminWarningList.svelte';
	import {
		compactWarnings,
		withAction,
		withFix,
		type AdminWarning
	} from '$lib/utils/admin-warnings/types';
	import {
		checkInAfterEndWarning,
		guestFullProfileWarning,
		guestNeedsInvitationWarning,
		invitationRequestsIgnoredWarning,
		invitationRequestsOffWarning,
		rsvpOnTicketedWarning
	} from '$lib/utils/admin-warnings/event';
	import type { EventCreateSchema } from '$lib/api/generated/types.gen';

	interface Props {
		formData: Partial<EventCreateSchema> & {
			requires_ticket?: boolean;
			requires_full_profile?: boolean;
		};
		onUpdate: (data: Partial<EventCreateSchema>) => void;
		/** Expands an accordion section of the parent step. */
		onOpenSection: (section: 'screening' | 'advanced') => void;
	}

	const { formData, onUpdate, onOpenSection }: Props = $props();

	// The fix controls sit in collapsed sections: open first, then focus.
	function reveal(
		warning: AdminWarning,
		section: 'screening' | 'advanced',
		target: string,
		label: () => string
	): AdminWarning {
		return withAction(warning, {
			label,
			run: async () => {
				onOpenSection(section);
				await tick();
				const el = document.getElementById(target);
				el?.scrollIntoView?.({ block: 'center' });
				el?.focus({ preventScroll: true });
			}
		});
	}

	// No B4: it needs a saved `open` status, and this wizard only edits a draft.
	// No questionnaires for B5b: the wizard only knows the org's list, not linked ones.
	const warnings = $derived.by(() => {
		const b1 = invitationRequestsOffWarning(formData);
		const b2 = invitationRequestsIgnoredWarning(formData);
		const b5a = guestFullProfileWarning(formData);
		const b5b = guestNeedsInvitationWarning({
			can_attend_without_login: formData.can_attend_without_login,
			accept_guest_questionnaires: formData.accept_guest_questionnaires,
			event_type: formData.event_type
		});
		const checkIn = formData.requires_ticket ? checkInAfterEndWarning(formData) : null;
		const rsvp = rsvpOnTicketedWarning(formData);
		return compactWarnings([
			b1 &&
				reveal(b1, 'screening', 'accept-invitation-requests', () =>
					m['adminWarnings.fixAllowInvitationRequests']()
				),
			// The radio of the type that makes invitation requests work (EssentialsStep, same page).
			b2 && withFix(b2, 'event-type-private', () => m['adminWarnings.fixEventType']()),
			b5a &&
				reveal(b5a, 'screening', 'requires-full-profile', () =>
					m['adminWarnings.fixRequireFullProfile']()
				),
			b5b &&
				reveal(b5b, 'advanced', 'can-attend-without-login', () =>
					m['adminWarnings.fixGuestAttendance']()
				),
			checkIn &&
				reveal(checkIn, 'advanced', 'check-in-opens', () => m['adminWarnings.fixCheckIn']()),
			rsvp &&
				withAction(rsvp, {
					label: () => m['adminWarnings.clearDeadline'](),
					run: () => onUpdate({ rsvp_before: '' })
				})
		]);
	});
</script>

<AdminWarningList {warnings} />
