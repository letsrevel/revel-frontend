<script lang="ts">
	// Test stub for OrganizationFilters: a button that marks the filter column.
	interface Props {
		onClearFilters: () => void;
	}
	const { onClearFilters }: Props = $props();
</script>

<button type="button" onclick={onClearFilters}>stub-clear-all</button>
