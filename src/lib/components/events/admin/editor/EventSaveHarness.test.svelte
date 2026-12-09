<script lang="ts">
	import { createEventSave, type EventSave, type EventSaveContext } from './event-save.svelte';

	interface Props {
		ctx: EventSaveContext;
		onReady: (api: EventSave) => void;
	}
	const { ctx, onReady }: Props = $props();
	// Test harness: the factory needs a component context (it creates mutations).
	// svelte-ignore state_referenced_locally
	onReady(createEventSave(ctx));
</script>
