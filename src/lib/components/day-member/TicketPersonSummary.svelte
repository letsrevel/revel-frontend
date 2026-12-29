<script lang="ts">
	import type { BuyerDayMemberSchema } from '$lib/api/generated/types.gen';
	import DayMemberStateBadge from './DayMemberStateBadge.svelte';
	import * as m from '$lib/paraglide/messages.js';

	/** The short form for ticket lists: who the ticket is for. */
	interface Props {
		dayMember: BuyerDayMemberSchema;
		class?: string;
	}
	const { dayMember, class: className = '' }: Props = $props();
</script>

{#if dayMember.state === 'deleted' || (dayMember.state === 'cancelled' && !dayMember.full_name)}
	<div class={className}><DayMemberStateBadge state={dayMember.state} /></div>
{:else if dayMember.full_name}
	<p class="break-words text-sm font-medium {className}">
		{m['dayMember.ticketFor']({ name: dayMember.full_name })}
	</p>
{/if}
