<script lang="ts">
	// Test stub for EventFilters: buttons that drive the page's handlers.
	interface Props {
		onUpdateFilters: (updates: { eventType?: 'conference'; tags?: string[] }) => void;
		onClearFilters: () => void;
	}
	const { onUpdateFilters, onClearFilters }: Props = $props();
</script>

<button type="button" onclick={() => onUpdateFilters({ eventType: 'conference' })}>
	stub-change-filter
</button>
<button type="button" onclick={onClearFilters}>stub-clear-all</button>
<button type="button" onclick={() => onUpdateFilters({ tags: undefined })}>stub-remove-tags</button>
