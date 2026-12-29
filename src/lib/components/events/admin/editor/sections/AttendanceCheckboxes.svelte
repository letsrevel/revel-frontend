<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import CheckboxListEditor from '../../CheckboxListEditor.svelte';
	import { createListingHint } from '../../listing-hint.svelte';
	import EditorSubGroup from './EditorSubGroup.svelte';
	import SaleStopNotice from '../../listings/SaleStopNotice.svelte';
	import { hasRequiredCheckbox, stopsSale, type AccessState } from '$lib/utils/sale-stop';
	import type { EditorFormData, EditorUpdate } from '../types';

	interface Props {
		formData: EditorFormData;
		onUpdate: EditorUpdate;
		eventId?: string | null;
		/** A save was refused because of the list. */
		showErrors?: boolean;
		/** The event as last saved. */
		savedAccess?: AccessState;
	}

	const { formData, onUpdate, eventId = null, showErrors = false, savedAccess }: Props = $props();

	const listingHint = createListingHint(() => eventId);
	const stops = $derived(
		!!savedAccess &&
			stopsSale(savedAccess, {
				...savedAccess,
				hasRequiredCheckbox: hasRequiredCheckbox(formData.checkbox_rows)
			})
	);
</script>

<EditorSubGroup title={m['checkboxes.adminTitle']()}>
	<CheckboxListEditor
		rows={formData.checkbox_rows ?? []}
		onChange={(rows) => onUpdate({ checkbox_rows: rows })}
		scope="event"
		idPrefix="event"
		showListingHint={listingHint.show}
		{showErrors}
	/>
	{#if eventId}
		<SaleStopNotice {eventId} active={stops} class="mt-4" />
	{/if}
</EditorSubGroup>
