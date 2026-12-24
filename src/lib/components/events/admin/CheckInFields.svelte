<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { EventCreateSchema } from '$lib/api/generated/types.gen';
	import { cn } from '$lib/utils/cn';
	import { formatDateTime, formatDateTimeReadback } from '$lib/utils/date';
	import CheckInLeadSelect from './CheckInLeadSelect.svelte';
	import {
		DEFAULT_CHECK_IN_LEAD_MINUTES,
		resolveCheckInOpening,
		resolveCheckInOpeningLocal
	} from './check-in-lead';

	interface Props {
		formData: Partial<EventCreateSchema>;
		onUpdate: (data: Partial<EventCreateSchema>) => void;
		validationErrors?: Record<string, string>;
	}

	const { formData, onUpdate, validationErrors = {} }: Props = $props();

	// "At an exact time" was picked while its field is still empty (or was cleared).
	let exactChosen = $state(false);
	const exact = $derived(!!formData.check_in_starts_at || exactChosen);
	const leadMinutes = $derived(formData.check_in_lead_minutes ?? DEFAULT_CHECK_IN_LEAD_MINUTES);

	const opening = $derived(resolveCheckInOpening(formData));
	const checkInEndReadback = $derived(formatDateTimeReadback(formData.check_in_ends_at));

	const leadError = $derived(validationErrors.check_in_lead_minutes);
	const startError = $derived(validationErrors.check_in_starts_at);
	const endError = $derived(validationErrors.check_in_ends_at);

	function chooseLead(minutes: number): void {
		exactChosen = false;
		// The backend uses the lead only when no exact time is set.
		onUpdate({ check_in_lead_minutes: minutes, check_in_starts_at: null });
	}

	function chooseExact(): void {
		exactChosen = true;
		// Start from the time that applies now. Like each date field here, it is a local time:
		// in the repeated hour of the autumn clock change, it means the first occurrence.
		onUpdate({ check_in_starts_at: resolveCheckInOpeningLocal(formData) || null });
	}

	function editExact(value: string): void {
		exactChosen = true;
		onUpdate({ check_in_starts_at: value || null });
	}

	const inputClass =
		'flex h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2';
</script>

<!-- Check-in window (ticketed events only). Shared by the wizard's DetailsStep
     and the event editor's Date & time section. -->
<div class="space-y-4">
	<div class="space-y-2">
		<label for="check-in-opens" class="block text-sm font-medium">
			{m['tierCheckIn.opensLabel']()}
		</label>
		<CheckInLeadSelect
			id="check-in-opens"
			{leadMinutes}
			{exact}
			onLead={chooseLead}
			onExact={chooseExact}
			invalid={!!leadError}
			describedBy={leadError
				? 'check-in-opens-error check-in-opens-resolved'
				: 'check-in-opens-resolved'}
		/>
		{#if leadError}
			<p id="check-in-opens-error" class="text-sm text-destructive" role="alert">{leadError}</p>
		{/if}

		{#if exact}
			<div class="space-y-2 pt-2">
				<label for="check-in-starts" class="block text-sm font-medium">
					{m['checkInLead.exactLabel']()}
				</label>
				<input
					id="check-in-starts"
					type="datetime-local"
					value={formData.check_in_starts_at || ''}
					oninput={(e) => editExact(e.currentTarget.value)}
					aria-invalid={startError ? 'true' : undefined}
					aria-describedby={startError
						? 'check-in-starts-error check-in-starts-hint'
						: 'check-in-starts-hint'}
					class={cn(inputClass, startError && 'border-destructive')}
				/>
				{#if startError}
					<p id="check-in-starts-error" class="text-sm text-destructive" role="alert">
						{startError}
					</p>
				{/if}
				<p id="check-in-starts-hint" class="text-xs text-muted-foreground">
					{m['detailsStep.checkinOpensAtHint']({
						timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
					})}
				</p>
			</div>
		{/if}

		<!-- Always mounted: a live region that appears with its text is often not announced. -->
		<p id="check-in-opens-resolved" class="text-xs text-muted-foreground" aria-live="polite">
			{#if opening}{m['checkInLead.resolved']({ value: formatDateTime(opening) })}{/if}
		</p>
	</div>

	<div class="space-y-2">
		<label for="check-in-ends" class="block text-sm font-medium">
			{m['detailsStep.checkinClosesAt']()}
		</label>
		<input
			id="check-in-ends"
			type="datetime-local"
			value={formData.check_in_ends_at || ''}
			oninput={(e) => onUpdate({ check_in_ends_at: e.currentTarget.value })}
			aria-invalid={endError ? 'true' : undefined}
			aria-describedby={endError ? 'check-in-ends-error' : undefined}
			class={cn(inputClass, endError && 'border-destructive')}
		/>
		{#if endError}
			<p id="check-in-ends-error" class="text-sm text-destructive" role="alert">{endError}</p>
		{/if}
		{#if checkInEndReadback}
			<p class="text-xs text-muted-foreground">
				{m['dateTimePicker.selectedDate']({ value: checkInEndReadback })}
			</p>
		{/if}
		<p class="text-xs text-muted-foreground">
			{m['detailsStep.checkinClosesAtHint']({
				timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
			})}
		</p>
	</div>
</div>
