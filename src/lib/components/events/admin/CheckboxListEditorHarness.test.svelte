<script lang="ts">
	import CheckboxListEditor from './CheckboxListEditor.svelte';
	import type { CheckboxRow } from './checkbox-draft';

	interface Props {
		initial: CheckboxRow[];
		onRows: (rows: CheckboxRow[]) => void;
		showErrors?: boolean;
		showListingHint?: boolean;
	}
	const { initial, onRows, showErrors = false, showListingHint = false }: Props = $props();

	// svelte-ignore state_referenced_locally
	let rows = $state(initial);
</script>

<CheckboxListEditor
	{rows}
	onChange={(next) => {
		rows = next;
		onRows(next);
	}}
	scope="tier"
	idPrefix="t"
	{showErrors}
	{showListingHint}
/>
<button type="button">outside</button>
