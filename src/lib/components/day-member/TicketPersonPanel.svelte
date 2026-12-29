<script lang="ts">
	import type { BuyerDayMemberSchema } from '$lib/api/generated/types.gen';
	import DayMemberEmailStatus from './DayMemberEmailStatus.svelte';
	import DayMemberStateBadge from './DayMemberStateBadge.svelte';
	import * as m from '$lib/paraglide/messages.js';

	/** The person of one ticket, as the buyer sees them. The buyer cannot change them. */
	interface Props {
		dayMember: BuyerDayMemberSchema;
	}
	const { dayMember }: Props = $props();
</script>

<div
	class="space-y-3 rounded-lg border border-border bg-muted/30 p-4 text-sm"
	data-testid="ticket-person-panel"
>
	<DayMemberStateBadge state={dayMember.state} />

	{#if dayMember.full_name || dayMember.email}
		<div class="break-words">
			{#if dayMember.full_name}
				<p class="font-medium">{m['dayMember.ticketFor']({ name: dayMember.full_name })}</p>
			{/if}
			{#if dayMember.email}
				<p class="text-muted-foreground">{dayMember.email}</p>
			{/if}
		</div>
	{/if}

	{#if dayMember.state === 'waiting'}
		<DayMemberEmailStatus status={dayMember.email_status ?? null} />
	{:else if dayMember.state === 'deleted'}
		<p>{m['dayMember.deletedPersonBody']()}</p>
	{/if}
</div>
