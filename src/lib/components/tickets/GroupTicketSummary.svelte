<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import { groupMemberNames, groupSizeOf } from './ticket-group';

	interface Props {
		/** A ticket: `group_size` and `group_members` from the API. */
		ticket: {
			group_size?: number | null;
			group_members?: ReadonlyArray<{ id: string; guest_name: string }> | null;
		};
		/** Also show "With {names}" for the people other than the holder. */
		showMembers?: boolean;
		class?: string;
	}

	const { ticket, showMembers = true, class: className = '' }: Props = $props();

	const size = $derived(groupSizeOf(ticket));
	const names = $derived(groupMemberNames(ticket));
</script>

{#if size != null}
	<span class="inline-flex flex-col items-start gap-1 {className}">
		<StatusBadge
			tone="neutral"
			size="sm"
			data-testid="group-ticket-badge"
			label={m['groupTickets.tickets.badge']({ count: size })}
		/>
		{#if showMembers && names.length > 0}
			<span class="text-xs text-muted-foreground" data-testid="group-ticket-members">
				{m['groupTickets.tickets.withMembers']({ names: names.join(', ') })}
			</span>
		{/if}
	</span>
{/if}
