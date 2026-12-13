<script lang="ts">
	import type { EventDetailSchema, OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';
	import EventEditor from './EventEditor.svelte';

	// Test-only: a data reload hands over new event and organization objects with the same ids.
	const {
		event,
		organization
	}: { event: EventDetailSchema; organization: OrganizationRetrieveSchema } = $props();
	let currentEvent = $state(event);
	let currentOrg = $state(organization);
	function reload(): void {
		currentEvent = { ...currentEvent };
		currentOrg = { ...currentOrg };
	}
</script>

<button type="button" onclick={reload}>reload-data</button>
<EventEditor organization={currentOrg} existingEvent={currentEvent} previewHref="/e" />
