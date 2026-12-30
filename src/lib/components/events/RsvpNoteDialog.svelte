<script lang="ts">
	/**
	 * The step before an RSVP is sent: the note for the organizers, the event
	 * checkboxes (#1610), or both.
	 */
	import { untrack } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { cn } from '$lib/utils/cn';
	import type { CheckboxSchema, RsvpStatus } from '$lib/api/generated/types.gen';
	import CheckboxFormFields from '$lib/components/common/CheckboxFormFields.svelte';
	import type { CheckboxFormState } from '$lib/components/common/checkbox-form.svelte';

	interface Props {
		open: boolean;
		answer: RsvpStatus;
		/** The user's currently stored note. Every submission overwrites the note
		 * wholesale server-side, so an unedited dialog must resubmit it as-is. */
		initialNote: string;
		isSubmitting: boolean;
		onConfirm: (note: string) => void;
		onCancel: () => void;
		/** False: the event takes no notes. */
		showNote?: boolean;
		/** The checkboxes to answer with this RSVP, if any. */
		checkboxes?: { state: CheckboxFormState; boxes: CheckboxSchema[] };
		/** Why the server did not take this RSVP. */
		error?: string | null;
	}

	let {
		open,
		answer,
		initialNote,
		isSubmitting,
		onConfirm,
		onCancel,
		showNote = true,
		checkboxes,
		error = null
	}: Props = $props();

	const MAX_NOTE_LENGTH = 500;
	let note = $state('');

	// Reseed from the stored note every time the dialog opens — submitting an
	// empty textarea clears a previously saved note, so prefill is load-bearing.
	// Only the opening reseeds: a later change must not wipe the typed note.
	$effect(() => {
		if (open) note = untrack(() => initialNote);
	});

	/** A problem with the boxes takes the focus, not the first field. */
	function handleOpenAutoFocus(event: Event): void {
		if (checkboxes?.state.errorIds.length || checkboxes?.state.notice) event.preventDefault();
	}

	const answerLabel = $derived.by(() => {
		if (answer === 'yes') return m['rsvpNoteDialog.answerYes']();
		if (answer === 'maybe') return m['rsvpNoteDialog.answerMaybe']();
		return m['rsvpNoteDialog.answerNo']();
	});

	// The confirm CTA mirrors the RSVP button the user clicked: same label
	// ("RSVP Yes/Maybe/No") and the selected-state color of RSVPButtons.
	const confirmLabel = $derived.by(() => {
		if (answer === 'yes') return m['rsvpNoteDialog.confirmYes']();
		if (answer === 'maybe') return m['rsvpNoteDialog.confirmMaybe']();
		return m['rsvpNoteDialog.confirmNo']();
	});

	const confirmClasses = $derived(
		cn(
			answer === 'yes' && 'bg-success text-success-foreground hover:bg-success/90',
			answer === 'maybe' && 'bg-highlight text-highlight-foreground hover:bg-highlight/90',
			answer === 'no' && 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
		)
	);
</script>

<Dialog.Root {open} onOpenChange={(isOpen) => !isOpen && onCancel()}>
	<!-- No way to close while the request runs: its answer needs the dialog. -->
	<Dialog.Content
		class="max-h-[90vh] overflow-y-auto sm:max-w-md"
		onOpenAutoFocus={handleOpenAutoFocus}
		escapeKeydownBehavior={isSubmitting ? 'ignore' : 'close'}
		interactOutsideBehavior={isSubmitting ? 'ignore' : 'close'}
		showCloseButton={!isSubmitting}
	>
		<Dialog.Header>
			<Dialog.Title>
				{showNote ? m['rsvpNoteDialog.title']() : m['checkboxes.rsvpTitle']()}
			</Dialog.Title>
			<Dialog.Description>
				{showNote
					? m['rsvpNoteDialog.description']({ answer: answerLabel })
					: m['checkboxes.rsvpDescription']()}
			</Dialog.Description>
		</Dialog.Header>

		<div class="min-w-0 space-y-4 py-2">
			{#if checkboxes}
				<CheckboxFormFields
					state={checkboxes.state}
					legend={m['checkboxes.legendEvent']()}
					boxes={checkboxes.boxes}
					disabled={isSubmitting}
				/>
			{/if}
			{#if showNote}
				<div class="space-y-2">
					<Label for="rsvp-note">{m['rsvpNoteDialog.noteLabel']()}</Label>
					<Textarea
						id="rsvp-note"
						bind:value={note}
						maxlength={MAX_NOTE_LENGTH}
						rows={4}
						disabled={isSubmitting}
						placeholder={m['rsvpNoteDialog.notePlaceholder']()}
						aria-describedby="rsvp-note-counter"
					/>
					<p
						id="rsvp-note-counter"
						class="text-right text-xs text-muted-foreground"
						aria-live="polite"
					>
						{m['rsvpNoteDialog.counter']({ count: note.length, max: MAX_NOTE_LENGTH })}
					</p>
				</div>
			{/if}
		</div>

		<!-- Next to the buttons: the top of a long dialog can be out of view. -->
		{#if error}
			<div role="alert" class="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
				<p class="font-semibold">{m['eventRSVP.rsvpFailed']()}</p>
				<p class="mt-1 break-words">{error}</p>
			</div>
		{/if}

		<Dialog.Footer class="gap-2 sm:gap-0">
			<Button variant="outline" onclick={onCancel} disabled={isSubmitting}>
				{m['rsvpNoteDialog.cancel']()}
			</Button>
			<Button
				onclick={() => onConfirm(note)}
				disabled={isSubmitting}
				aria-busy={isSubmitting}
				class={confirmClasses}
			>
				{isSubmitting ? m['rsvpNoteDialog.submitting']() : confirmLabel}
			</Button>
		</Dialog.Footer>
		<span class="sr-only" aria-live="polite">
			{isSubmitting ? m['rsvpNoteDialog.submitting']() : ''}
		</span>
	</Dialog.Content>
</Dialog.Root>
