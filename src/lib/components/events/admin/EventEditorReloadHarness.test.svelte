<script lang="ts">
	import type { EventDetailSchema, OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';
	import EventEditor from './EventEditor.svelte';

	// Test-only: swaps in a new event object with the same id, like a data reload.
	const {
		event,
		organization
	}: { event: EventDetailSchema; organization: OrganizationRetrieveSchema } = $props();
	let current = $state(event);
</script>

<button type="button" onclick={() => (current = { ...current })}>reload-event</button>
<EventEditor {organization} existingEvent={current} previewHref="/e" />
