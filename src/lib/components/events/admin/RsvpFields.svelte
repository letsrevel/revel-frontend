<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { EventCreateSchema } from '$lib/api/generated/types.gen';
	import { formatDateTimeReadback } from '$lib/utils/date';
	import AdminWarningList from '$lib/components/admin-warnings/AdminWarningList.svelte';
	import { compactWarnings, withFix } from '$lib/utils/admin-warnings/types';
	import { rsvpAfterEndWarning } from '$lib/utils/admin-warnings/event';
	import AcceptNotesField from './AcceptNotesField.svelte';

	interface Props {
		formData: Partial<EventCreateSchema>;
		onUpdate: (data: Partial<EventCreateSchema>) => void;
		/** Saved event id. Unset while unsaved (wizard): the warning cannot be dismissed. */
		eventId?: string | null;
	}

	const { formData, onUpdate, eventId = null }: Props = $props();

	const rsvpReadback = $derived(formatDateTimeReadback(formData.rsvp_before));

	const rsvpWarnings = $derived.by(() => {
		const warning = rsvpAfterEndWarning(formData);
		return compactWarnings([
			warning && withFix(warning, 'rsvp-before', () => m['adminWarnings.fixRsvpDeadline']())
		]);
	});
</script>

<!-- RSVP deadline + RSVP notes (non-ticketed events). Shared by the wizard's
     DetailsStep accordion and the event editor's Attendance section. Ticketed
     events render AcceptNotesField on its own in both places. -->
<div class="space-y-4">
	<div class="space-y-2">
		<label for="rsvp-before" class="block text-sm font-medium">
			{m['detailsStep.rsvpDeadline']()}
		</label>
		<input
			id="rsvp-before"
			type="datetime-local"
			value={formData.rsvp_before || ''}
			oninput={(e) => onUpdate({ rsvp_before: e.currentTarget.value })}
			class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
		/>
		{#if rsvpReadback}
			<p class="text-xs text-muted-foreground">
				{m['dateTimePicker.selectedDate']({ value: rsvpReadback })}
			</p>
		{/if}
		<p class="text-xs text-muted-foreground">
			{m['detailsStep.rsvpDeadlineHint']({
				timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
			})}
		</p>
	</div>

	<AdminWarningList
		warnings={rsvpWarnings}
		entityId={eventId ?? undefined}
		fallbackFocusId="rsvp-before"
	/>

	<AcceptNotesField {formData} {onUpdate} />
</div>
