<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import CheckboxListEditor from './CheckboxListEditor.svelte';
	import type { CheckboxRow } from './checkbox-draft';
	import { createListingHint } from './listing-hint.svelte';

	interface Props {
		rows: CheckboxRow[];
		eventId: string;
		isPending?: boolean;
	}

	let { rows = $bindable(), eventId, isPending = false }: Props = $props();

	const listingHint = createListingHint(() => eventId);
</script>

<div class="space-y-3 border-t border-border pt-4">
	<h3 class="text-sm font-semibold">{m['checkboxes.adminTitle']()}</h3>
	<CheckboxListEditor
		{rows}
		onChange={(next) => (rows = next)}
		scope="tier"
		idPrefix="tier"
		showListingHint={listingHint.show}
		disabled={isPending}
	/>
</div>
