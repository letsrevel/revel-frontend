<script lang="ts">
	const {
		event,
		onClose,
		onPublish
	}: {
		event?: { id: string };
		onClose?: (id: string) => void;
		onPublish?: (id: string) => void;
	} = $props();
</script>

{#if onClose}
	<button type="button" onclick={() => onClose(event?.id ?? '')}>Close event</button>
{/if}
{#if onPublish}
	<button type="button" onclick={() => onPublish(event?.id ?? '')}>Publish event</button>
{/if}
