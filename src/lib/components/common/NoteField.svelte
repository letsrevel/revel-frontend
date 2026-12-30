<script lang="ts">
	/** The optional note for the organizers, with its character counter. */
	import * as m from '$lib/paraglide/messages.js';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';

	interface Props {
		value: string;
		id: string;
		/** No default: each kind of note has its own limit on the server. */
		maxLength: number;
		rows?: number;
		disabled?: boolean;
	}

	let { value = $bindable(), id, maxLength, rows = 3, disabled = false }: Props = $props();

	const counterId = $derived(`${id}-counter`);
</script>

<div class="space-y-2">
	<Label for={id}>{m['rsvpNoteDialog.noteLabel']()}</Label>
	<Textarea
		{id}
		bind:value
		maxlength={maxLength}
		{rows}
		{disabled}
		placeholder={m['rsvpNoteDialog.notePlaceholder']()}
		aria-describedby={counterId}
	/>
	<p id={counterId} class="text-right text-xs text-muted-foreground" aria-live="polite">
		{m['rsvpNoteDialog.counter']({ count: value.length, max: maxLength })}
	</p>
</div>
