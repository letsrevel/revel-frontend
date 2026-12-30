<script lang="ts">
	/** One list of checkboxes and its notice, inside a dialog (#1610). */
	import { tick } from 'svelte';
	import type { CheckboxSchema } from '$lib/api/generated/types.gen';
	import type { CheckboxTicks } from '$lib/utils/checkbox-answers';
	import CheckboxAnswers from './CheckboxAnswers.svelte';
	import type { CheckboxFormState } from './checkbox-form.svelte';

	interface Props {
		state: CheckboxFormState;
		boxes: CheckboxSchema[];
		legend: string;
		disabled?: boolean;
		/** Box id to the tick that was already sent. These boxes cannot change. */
		locked?: CheckboxTicks;
		lockedReason?: string;
	}

	const { state: answers, boxes, legend, disabled = false, locked, lockedReason }: Props = $props();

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
	{legend}
	{boxes}
	ticks={answers.ticks}
	onToggle={answers.toggle}
	errorIds={answers.errorIds}
	{disabled}
	{locked}
	{lockedReason}
	{idPrefix}
/>
