<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Label } from '$lib/components/ui/label';
	import CheckInLeadSelect from '$lib/components/events/admin/CheckInLeadSelect.svelte';

	interface Props {
		leadMinutes: number;
		/** The template has a stored exact opening time, so the lead does not apply. */
		hasExactTime: boolean;
		onLead: (minutes: number) => void;
		disabled?: boolean;
	}

	const { leadMinutes, hasExactTime, onLead, disabled = false }: Props = $props();
</script>

<div class="space-y-2">
	{#if hasExactTime}
		<p class="text-sm font-medium leading-none">{m['tierCheckIn.opensLabel']()}</p>
		<p class="text-xs text-muted-foreground" data-testid="template-edit-check-in-exact">
			{m['checkInLead.templateExact']()}
		</p>
	{:else}
		<Label for="template-check-in-lead">{m['tierCheckIn.opensLabel']()}</Label>
		<CheckInLeadSelect
			id="template-check-in-lead"
			{leadMinutes}
			{onLead}
			{disabled}
			describedBy="template-check-in-lead-hint"
			testId="template-edit-check-in-lead"
		/>
		<p class="text-xs text-muted-foreground" id="template-check-in-lead-hint">
			{m['checkInLead.templateHint']()}
		</p>
	{/if}
</div>
