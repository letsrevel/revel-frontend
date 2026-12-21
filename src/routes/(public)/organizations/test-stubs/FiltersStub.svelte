<script lang="ts">
	// Test stub for OrganizationFilters: buttons that drive the page's handlers.
	interface Props {
		onUpdateFilters: (updates: { tags?: string[] }) => void;
		onClearFilters: () => void;
	}
	const { onUpdateFilters, onClearFilters }: Props = $props();
</script>

<button type="button" onclick={onClearFilters}>stub-clear-all</button>
<button type="button" onclick={() => onUpdateFilters({ tags: undefined })}>stub-remove-tags</button>
