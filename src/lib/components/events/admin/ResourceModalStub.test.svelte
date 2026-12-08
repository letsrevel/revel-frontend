<script lang="ts">
	import type { AdditionalResourceSchema } from '$lib/api/generated/types.gen';

	// Test stand-in for ResourceModal: exposes the preselected events and lets
	// a test finish the create flow.
	const {
		initialEventIds = [],
		onSuccess,
		onClose
	}: {
		initialEventIds?: string[];
		onSuccess: (resource?: AdditionalResourceSchema) => void;
		onClose: () => void;
	} = $props();
</script>

<div role="dialog" aria-label="stub-modal">
	<p data-testid="preselected">{initialEventIds.join(',')}</p>
	<button
		type="button"
		onclick={() => onSuccess({ id: 'new-res', resource_type: 'link', event_ids: initialEventIds })}
	>
		finish
	</button>
	<!-- The organizer unticked the event in the form: the resource is not linked to it. -->
	<button
		type="button"
		onclick={() => onSuccess({ id: 'new-res', resource_type: 'link', event_ids: [] })}
	>
		finish unlinked
	</button>
	<button type="button" onclick={onClose}>close</button>
</div>
