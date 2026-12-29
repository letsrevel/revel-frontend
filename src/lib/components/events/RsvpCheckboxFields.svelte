<script lang="ts">
	/** The event checkboxes and their notice, inside an RSVP dialog (#1610). */
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import type { CheckboxSchema } from '$lib/api/generated/types.gen';
	import CheckboxAnswers from '$lib/components/common/CheckboxAnswers.svelte';
	import type { RsvpCheckboxState } from './rsvp-checkboxes.svelte';

	interface Props {
		state: RsvpCheckboxState;
		boxes: CheckboxSchema[];
		disabled?: boolean;
	}

	const { state: answers, boxes, disabled = false }: Props = $props();

	const idPrefix = $props.id();

	let list = $state<ReturnType<typeof CheckboxAnswers>>();
	let noticeElement = $state<HTMLParagraphElement>();

	// A disabled box cannot take the focus, so this waits for the end of a request.
	$effect(() => {
		if (!answers.focusPending || disabled) return;
		answers.focusPending = false;
		void tick().then(() => {
			if (answers.errorIds.length > 0) list?.focusFirstError();
			else noticeElement?.focus();
		});
	});
</script>

{#if answers.notice}
	<p
		bind:this={noticeElement}
		role="alert"
		tabindex="-1"
		class="rounded-md border border-border bg-muted p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
	>
		{answers.notice}
	</p>
{/if}

<CheckboxAnswers
	bind:this={list}
	legend={m['checkboxes.legendEvent']()}
	{boxes}
	ticks={answers.ticks}
	onToggle={answers.toggle}
	errorIds={answers.errorIds}
	{disabled}
	{idPrefix}
/>
