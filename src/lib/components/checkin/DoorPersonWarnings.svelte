<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import ComplianceCallout from '$lib/components/compliance/ComplianceCallout.svelte';
	import {
		dayMemberBannedMessage,
		type DoorDayMember
	} from '$lib/components/tickets/door-day-member';

	/** What staff must know about the person of a ticket before the check-in. */
	interface Props {
		person: DoorDayMember | null | undefined;
		organizationName?: string | null;
	}

	const { person, organizationName }: Props = $props();
</script>

{#if person?.banned}
	<ComplianceCallout tone="warning" role={null} testId="door-person-banned">
		<p class="font-semibold">{dayMemberBannedMessage(person, organizationName)}</p>
	</ComplianceCallout>
{/if}
{#if person?.name_check}
	<ComplianceCallout tone="warning" role={null} testId="door-person-name-check">
		<p>{m['dayMember.doorNameCheck']()}</p>
	</ComplianceCallout>
{/if}
