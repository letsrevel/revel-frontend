<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import CheckboxListEditor from '$lib/components/events/admin/CheckboxListEditor.svelte';
	import type { CheckboxRow } from '$lib/components/events/admin/checkbox-draft';

	interface Props {
		rows: CheckboxRow[];
		disabled?: boolean;
	}

	let { rows = $bindable(), disabled = false }: Props = $props();
</script>

<section class="space-y-4 border-t border-border pt-6">
	<h3 class="text-sm font-semibold">{m['checkboxes.adminTitle']()}</h3>
	<CheckboxListEditor
		{rows}
		onChange={(next) => (rows = next)}
		scope="event"
		idPrefix="template"
		{disabled}
	/>
</section>
