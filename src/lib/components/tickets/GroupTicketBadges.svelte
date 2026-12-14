<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';

	interface Props {
		/** The ticket's own id. */
		ticketId: string | null | undefined;
		/** Shared by every member of a group (the lead ticket's id); null for a single ticket. */
		groupId: string | null | undefined;
		/** The tier's people_per_ticket. */
		groupSize: number | null | undefined;
		/** Admin lists: also show the short group id as small muted text. */
		showGroupId?: boolean;
		class?: string;
	}

	const {
		ticketId,
		groupId,
		groupSize,
		showGroupId = false,
		class: className = ''
	}: Props = $props();
</script>

{#if groupId}
	{#if groupSize != null}
		<StatusBadge
			tone="neutral"
			size="sm"
			data-testid="group-ticket-badge"
			class={className}
			label={m['groupTickets.tickets.badge']({ count: groupSize })}
		/>
	{/if}
	{#if ticketId === groupId}
		<StatusBadge
			tone="neutral"
			size="sm"
			data-testid="group-lead-badge"
			class={className}
			label={m['groupTickets.tickets.leadBadge']()}
		/>
	{/if}
	{#if showGroupId}
		<span class="text-xs text-muted-foreground" data-testid="group-id-label">
			{m['groupTickets.tickets.groupIdLabel']({ id: groupId.slice(0, 8) })}
		</span>
	{/if}
{/if}
