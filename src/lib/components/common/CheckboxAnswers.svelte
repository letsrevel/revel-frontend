<script lang="ts" module>
	import { Marked } from 'marked';
	import { sanitizeHtml } from '$lib/utils/sanitize';

	const linkProbe = new Marked({ gfm: true });

	/** Does the rendered text have a link? Raw `<a>` HTML counts too. */
	export function hasLink(text: string): boolean {
		return /<a\s[^>]*href=/.test(sanitizeHtml(String(linkProbe.parse(text))));
	}
</script>

<script lang="ts">
	import { AlertCircle } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import type { CheckboxSchema } from '$lib/api/generated/types.gen';
	import { isLongCheckboxText, type CheckboxTicks } from '$lib/utils/checkbox-answers';
	import MarkdownContent from './MarkdownContent.svelte';

	interface Props {
		legend: string;
		boxes: CheckboxSchema[];
		ticks: CheckboxTicks;
		onToggle: (id: string, accepted: boolean) => void;
		/** Boxes that miss a required tick. */
		errorIds?: string[];
		disabled?: boolean;
		/** Box id to the tick that was already sent. These boxes cannot change. */
		locked?: CheckboxTicks;
		lockedReason?: string;
		/** Keeps DOM ids unique: the same box can be on a page two times. */
		idPrefix: string;
	}

	const {
		legend,
		boxes,
		ticks,
		onToggle,
		errorIds = [],
		disabled = false,
		locked = {},
		lockedReason,
		idPrefix
	}: Props = $props();

	let fieldset = $state<HTMLFieldSetElement>();

	const anyLink = $derived(boxes.some((box) => hasLink(box.text)));
	const anyLocked = $derived(boxes.some((box) => Object.hasOwn(locked, box.id)));
	const lockedReasonId = $derived(`${idPrefix}-locked-reason`);

	const rows = $derived(
		boxes.map((box, index) => {
			const inputId = `${idPrefix}-${box.id}`;
			const long = isLongCheckboxText(box.text);
			const isLocked = Object.hasOwn(locked, box.id);
			const hasError = errorIds.includes(box.id);
			const describedBy = [
				long ? `${inputId}-region` : null,
				`${inputId}-need`,
				hasError ? `${inputId}-error` : null,
				isLocked && lockedReason ? lockedReasonId : null
			]
				.filter(Boolean)
				.join(' ');
			return { box, number: index + 1, inputId, long, isLocked, hasError, describedBy };
		})
	);

	/** Move the focus to the first box, in display order, that has an error. */
	export function focusFirstError(): void {
		const first = boxes.find((box) => errorIds.includes(box.id));
		if (!first) return;
		const inputs = fieldset?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [];
		Array.from(inputs)
			.find((input) => input.value === first.id)
			?.focus();
	}
</script>

{#if boxes.length > 0}
	<fieldset bind:this={fieldset} class="min-w-0 space-y-3">
		<legend class="mb-2 max-w-full break-words text-sm font-bold">{legend}</legend>
		{#if anyLocked && lockedReason}
			<p id={lockedReasonId} class="text-sm text-muted-foreground">{lockedReason}</p>
		{/if}
		{#if anyLink}
			<p class="text-xs text-muted-foreground">{m['checkboxes.linksNewTab']()}</p>
		{/if}

		{#each rows as { box, number, inputId, long, isLocked, hasError, describedBy } (box.id)}
			<div class="min-w-0 space-y-2">
				{#if long}
					<!-- Names the text for the checkbox. The full text is not its
					     description: a screen reader would read all of it. -->
					<span id="{inputId}-region" class="sr-only">
						{m['checkboxes.longTextRegion']({ number })}
					</span>
					<MarkdownContent
						content={box.text}
						linksInNewTab
						ariaLabel={m['checkboxes.longTextRegion']({ number })}
						class="max-h-48 overflow-y-auto break-words rounded-md border border-border p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					/>
				{/if}
				<div class="flex min-w-0 items-start gap-3">
					<input
						type="checkbox"
						id={inputId}
						value={box.id}
						autocomplete="off"
						class="mt-0.5 size-6 shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
						checked={isLocked ? locked[box.id] : ticks[box.id] === true}
						{disabled}
						aria-disabled={isLocked ? 'true' : undefined}
						aria-invalid={hasError ? 'true' : undefined}
						aria-describedby={describedBy}
						onclick={(event) => {
							// Cancels the toggle of a click, Space or label click.
							if (isLocked) event.preventDefault();
						}}
						onchange={(event) => {
							if (!isLocked) onToggle(box.id, event.currentTarget.checked);
						}}
					/>
					<div class="min-w-0 flex-1">
						<label for={inputId} class="block min-h-6 break-words text-sm">
							{#if long}
								{m['checkboxes.longTextLabel']()}
							{:else}
								<MarkdownContent content={box.text} inline linksInNewTab class="break-words" />
							{/if}
						</label>
						<span id="{inputId}-need" class="text-xs text-muted-foreground">
							{box.required ? m['checkboxes.required']() : m['checkboxes.optional']()}
						</span>
						{#if hasError}
							<p
								id="{inputId}-error"
								role="alert"
								class="mt-1 flex items-center gap-1 text-sm text-destructive"
							>
								<AlertCircle class="size-4 shrink-0" aria-hidden="true" />
								{m['checkboxes.missing']()}
							</p>
						{/if}
					</div>
				</div>
			</div>
		{/each}
	</fieldset>
{/if}
