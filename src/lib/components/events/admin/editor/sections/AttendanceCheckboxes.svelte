<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import CheckboxListEditor from '../../CheckboxListEditor.svelte';
	import { createListingHint } from '../../listing-hint.svelte';
	import EditorSubGroup from './EditorSubGroup.svelte';
	import type { EditorFormData, EditorUpdate } from '../types';

	interface Props {
		formData: EditorFormData;
		onUpdate: EditorUpdate;
		eventId?: string | null;
		/** A save was refused because of the list. */
		showErrors?: boolean;
	}

	const { formData, onUpdate, eventId = null, showErrors = false }: Props = $props();

	const listingHint = createListingHint(() => eventId);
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
</EditorSubGroup>
