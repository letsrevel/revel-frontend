<script lang="ts">
	const { event, onClose }: { event: { id: string }; onClose?: (id: string) => void } = $props();
</script>

<button type="button" onclick={() => onClose?.(event.id)}>Close event</button>
