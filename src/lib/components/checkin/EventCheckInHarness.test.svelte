<script lang="ts">
	import { createTicketScanCheckIn } from '$lib/components/tickets/ticket-scan-checkin.svelte';
	import type { AdminTicketSchema } from '$lib/api/generated/types.gen';
	import EventCheckInDialogs from './EventCheckInDialogs.svelte';

	const { ticket }: { ticket: AdminTicketSchema } = $props();
	const flow = createTicketScanCheckIn({
		getEventId: () => 'evt',
		getAccessToken: () => 'tok',
		getOrganizationName: () => 'Night Club'
	});
</script>

<button onclick={() => flow.openCheckIn(ticket)}>Open row</button>
<EventCheckInDialogs {flow} organizationName="Night Club" />
