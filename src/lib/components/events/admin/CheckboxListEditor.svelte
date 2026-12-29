<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { ArrowDown, ArrowUp, Plus, Trash2 } from '@lucide/svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import MarkdownEditor from '$lib/components/forms/MarkdownEditor.svelte';
	import { Button } from '$lib/components/ui/button';
	import {
		checkboxRowErrors,
		newCheckboxRow,
		MAX_CHECKBOXES,
		MAX_CHECKBOX_TEXT,
		type CheckboxRow,
		type CheckboxRowError
	} from './checkbox-draft';

	interface Props {
		rows: CheckboxRow[];
		onChange: (rows: CheckboxRow[]) => void;
		/** Which intro text to show. */
		scope: 'event' | 'tier';
		/** Keeps ids apart when two editors are on one page. */
		idPrefix: string;
		/** The organization sells on a listing platform: say what a required box does there. */
		showListingHint?: boolean;
		/** A save was tried: show every error, also on rows that were not touched. */
		showErrors?: boolean;
		disabled?: boolean;
	}

	const {
		rows,
		onChange,
		scope,
		idPrefix,
		showListingHint = false,
		showErrors = false,
		disabled = false
	}: Props = $props();

	let root = $state<HTMLDivElement | null>(null);
	const touched = new SvelteSet<string>();
	const errors = $derived(checkboxRowErrors(rows));
	const full = $derived(rows.length >= MAX_CHECKBOXES);
	const limitId = $derived(`${idPrefix}-checkbox-limit`);

	function errorText(error: CheckboxRowError | null): string | undefined {
		if (error === 'blank') return m['checkboxes.errorBlank']();
		if (error === 'tooLong') return m['checkboxes.errorTooLong']({ max: MAX_CHECKBOX_TEXT });
		if (error === 'duplicate') return m['checkboxes.errorDuplicate']();
		return undefined;
	}

	function patch(key: string, change: Partial<Omit<CheckboxRow, 'key'>>): void {
		onChange(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
	}

	function setText(key: string, text: string): void {
		touched.add(key);
		patch(key, { text });
	}

	function add(): void {
		if (full || disabled) return;
		onChange([...rows, newCheckboxRow()]);
	}

	function focusInRow(key: string, selector: string): void {
		root?.querySelector<HTMLElement>(`[data-row="${key}"] ${selector}`)?.focus();
	}

	async function move(index: number, step: -1 | 1): Promise<void> {
		const target = index + step;
		if (disabled || target < 0 || target >= rows.length) return;
		const next = [...rows];
		const [row] = next.splice(index, 1);
		next.splice(target, 0, row);
		onChange(next);
		// Moving a DOM node can drop its focus: put it back on the same button.
		await tick();
		focusInRow(row.key, `[data-action="${step === -1 ? 'up' : 'down'}"]`);
	}

	async function remove(index: number): Promise<void> {
		const next = rows.filter((_, i) => i !== index);
		onChange(next);
		await tick();
		const following = next[index];
		if (following) focusInRow(following.key, ':is([contenteditable="true"], textarea)');
		else root?.querySelector<HTMLElement>('[data-action="add"]')?.focus();
	}

	/** True when the focus went somewhere outside `container`. */
	function left(container: EventTarget | null, event: FocusEvent): boolean {
		return !(container as HTMLElement).contains(event.relatedTarget as Node | null);
	}
</script>

<div
	bind:this={root}
	class="space-y-4"
	onfocusout={(e) => {
		// A new row that never had the focus counts as touched once the editor is left.
		if (left(e.currentTarget, e)) rows.forEach((row) => touched.add(row.key));
	}}
>
	<div class="space-y-1 text-sm text-muted-foreground">
		<p>
			{scope === 'event' ? m['checkboxes.adminIntroEvent']() : m['checkboxes.adminIntroTier']()}
		</p>
		<p>{m['checkboxes.adminNewOnly']()}</p>
		<p>{m['checkboxes.adminLinkHint']()}</p>
		{#if showListingHint}
			<p>
				{scope === 'event'
					? m['checkboxes.adminListingHintEvent']()
					: m['checkboxes.adminListingHint']()}
			</p>
		{/if}
	</div>

	{#if rows.length > 0}
		<!-- One time above the rows, not in each row: it is about the "Required" switches. -->
		<p class="text-sm">{m['checkboxes.adminConsentHint']()}</p>
		<ol class="space-y-4">
			{#each rows as row, index (row.key)}
				{@const number = index + 1}
				{@const hintId = `${idPrefix}-checkbox-${row.key}-required-hint`}
				<li
					data-row={row.key}
					onfocusout={(e) => {
						if (left(e.currentTarget, e)) touched.add(row.key);
					}}
				>
					<fieldset class="min-w-0 space-y-3 rounded-md border border-border p-3">
						<legend class="sr-only">{m['checkboxes.adminText']({ number })}</legend>
						<MarkdownEditor
							id="{idPrefix}-checkbox-{row.key}"
							label={m['checkboxes.adminText']({ number })}
							rows={3}
							bind:value={() => row.text, (text) => setText(row.key, text)}
							error={showErrors || touched.has(row.key) ? errorText(errors[index]) : undefined}
							{disabled}
						/>
						<div class="flex flex-wrap items-start justify-between gap-3">
							<div class="min-w-0">
								<label class="flex cursor-pointer items-center gap-2 text-sm font-medium">
									<input
										type="checkbox"
										checked={row.required}
										onchange={(e) => patch(row.key, { required: e.currentTarget.checked })}
										aria-describedby={hintId}
										class="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring"
										{disabled}
									/>
									{m['checkboxes.adminRequired']()}
								</label>
								<p id={hintId} class="text-sm text-muted-foreground">
									{m['checkboxes.adminRequiredHint']()}
								</p>
							</div>
							<div class="flex gap-1">
								<Button
									type="button"
									variant="outline"
									size="icon"
									data-action="up"
									aria-label={m['checkboxes.adminMoveUp']({ number })}
									aria-disabled={index === 0}
									class="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
									onclick={() => move(index, -1)}
									{disabled}
								>
									<ArrowUp class="h-4 w-4" aria-hidden="true" />
								</Button>
								<Button
									type="button"
									variant="outline"
									size="icon"
									data-action="down"
									aria-label={m['checkboxes.adminMoveDown']({ number })}
									aria-disabled={index === rows.length - 1}
									class="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
									onclick={() => move(index, 1)}
									{disabled}
								>
									<ArrowDown class="h-4 w-4" aria-hidden="true" />
								</Button>
								<Button
									type="button"
									variant="outline"
									size="icon"
									aria-label={m['checkboxes.adminRemove']({ number })}
									onclick={() => remove(index)}
									{disabled}
								>
									<Trash2 class="h-4 w-4" aria-hidden="true" />
								</Button>
							</div>
						</div>
					</fieldset>
				</li>
			{/each}
		</ol>
	{/if}

	<div class="space-y-1">
		<Button
			type="button"
			variant="outline"
			data-action="add"
			aria-disabled={full}
			aria-describedby={full ? limitId : undefined}
			class="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
			onclick={add}
			{disabled}
		>
			<Plus class="mr-2 h-4 w-4" aria-hidden="true" />
			{m['checkboxes.adminAdd']()}
		</Button>
		{#if full}
			<p id={limitId} class="text-sm text-muted-foreground">
				{m['checkboxes.adminLimit']({ max: MAX_CHECKBOXES })}
			</p>
		{/if}
	</div>
</div>
