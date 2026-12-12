<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { tick } from 'svelte';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Button } from '$lib/components/ui/button';
	import MarkdownEditor from '$lib/components/forms/MarkdownEditor.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import { MessageCircleQuestion, Plus, Trash2, ArrowUp, ArrowDown } from '@lucide/svelte';
	import { cn } from '$lib/utils/cn';
	import {
		FAQ_ANSWER_MAX,
		FAQ_MAX_ENTRIES,
		FAQ_QUESTION_MAX,
		emptyFaqRow,
		moveFaqRow,
		textLength,
		type FaqRow
	} from './faq-rows';

	interface Props {
		rows: FaqRow[];
		/** Show errors on invalid rows (set after a failed save attempt). */
		attempted?: boolean;
		disabled?: boolean;
		/** Prefix for element ids, so two editors can coexist on a page. */
		idPrefix?: string;
	}

	let {
		rows = $bindable([]),
		attempted = false,
		disabled = false,
		idPrefix = 'faq'
	}: Props = $props();

	const atLimit = $derived(rows.length >= FAQ_MAX_ENTRIES);

	async function addRow(): Promise<void> {
		if (atLimit) return;
		const row = emptyFaqRow();
		rows = [...rows, row];
		await tick();
		document.getElementById(`${idPrefix}-question-${row.id}`)?.focus();
	}

	async function removeRow(id: number): Promise<void> {
		const index = rows.findIndex((r) => r.id === id);
		if (index < 0) return;
		rows = rows.filter((r) => r.id !== id);
		await tick();
		// Keep focus in the list: the row now at this index, else the previous one, else Add.
		const neighbour = rows[index] ?? rows[index - 1];
		const target = neighbour
			? document.getElementById(`${idPrefix}-remove-${neighbour.id}`)
			: document.getElementById(`${idPrefix}-add`);
		target?.focus();
	}

	async function move(index: number, delta: -1 | 1): Promise<void> {
		const row = rows[index];
		const next = moveFaqRow(rows, index, delta);
		rows = next;
		await tick();
		const newIndex = next.findIndex((r) => r.id === row.id);
		const want = delta === -1 ? 'up' : 'down';
		const other = delta === -1 ? 'down' : 'up';
		const primary = document.getElementById(`${idPrefix}-${want}-${row.id}`);
		const target =
			primary instanceof HTMLButtonElement && !primary.disabled
				? primary
				: document.getElementById(`${idPrefix}-${other}-${row.id}`);
		if (newIndex >= 0) target?.focus();
	}
</script>

<div class="space-y-4">
	<div class="flex items-start gap-2">
		<MessageCircleQuestion class="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
		<div>
			<h3 class="text-sm font-medium text-foreground">{m['faq.admin.title']()}</h3>
			<p class="mt-1 text-xs text-muted-foreground">{m['faq.admin.description']()}</p>
			{#if rows.length > 0}
				<p class="mt-1 text-xs text-muted-foreground">
					{m['faq.admin.count']({ count: rows.length, max: FAQ_MAX_ENTRIES })}
				</p>
			{/if}
		</div>
	</div>

	{#if rows.length === 0}
		<EmptyState
			icon={MessageCircleQuestion}
			title={m['faq.admin.emptyTitle']()}
			body={m['faq.admin.empty']()}
		/>
	{:else}
		<ul class="space-y-4">
			{#each rows as row, index (row.id)}
				{@const q = row.question.trim()}
				{@const a = row.answer.trim()}
				{@const touched = q !== '' || a !== ''}
				{@const questionMissing = attempted && touched && q === ''}
				{@const answerMissing = attempted && touched && a === ''}
				{@const questionLong = textLength(row.question.trim()) > FAQ_QUESTION_MAX}
				{@const answerLong = textLength(row.answer) > FAQ_ANSWER_MAX}
				{@const questionError = attempted && (questionMissing || questionLong)}
				{@const answerError = attempted && (answerMissing || answerLong)}
				{@const qid = `${idPrefix}-question-${row.id}`}
				{@const aid = `${idPrefix}-answer-${row.id}`}
				<li class="space-y-3 rounded-lg border bg-muted/30 p-4">
					<div class="flex items-center justify-between gap-2">
						<span class="text-xs font-medium text-muted-foreground">
							{m['faq.admin.entryNumber']({ number: index + 1 })}
						</span>
						<div class="flex items-center gap-1">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								id="{idPrefix}-up-{row.id}"
								onclick={() => move(index, -1)}
								disabled={disabled || index === 0}
								aria-label={m['faq.admin.moveUp']({ number: index + 1 })}
								class="h-8 px-2"
							>
								<ArrowUp class="h-4 w-4" aria-hidden="true" />
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								id="{idPrefix}-down-{row.id}"
								onclick={() => move(index, 1)}
								disabled={disabled || index === rows.length - 1}
								aria-label={m['faq.admin.moveDown']({ number: index + 1 })}
								class="h-8 px-2"
							>
								<ArrowDown class="h-4 w-4" aria-hidden="true" />
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								id="{idPrefix}-remove-{row.id}"
								onclick={() => removeRow(row.id)}
								{disabled}
								aria-label={m['faq.admin.remove']({ number: index + 1 })}
								class="h-8 px-2 text-destructive hover:text-destructive"
							>
								<Trash2 class="h-4 w-4" aria-hidden="true" />
							</Button>
						</div>
					</div>

					<div>
						<Label for={qid}>
							{m['faq.admin.question']()}
							<span class="sr-only">{index + 1}</span>
							<span class="text-destructive">*</span>
						</Label>
						<Input
							id={qid}
							bind:value={row.question}
							placeholder={m['faq.admin.questionPlaceholder']()}
							{disabled}
							aria-invalid={questionError}
							aria-describedby="{qid}-count{questionError ? ` ${qid}-error` : ''}"
						/>
						<p
							id="{qid}-count"
							class={cn(
								'mt-1 text-xs',
								questionLong ? 'text-destructive' : 'text-muted-foreground'
							)}
						>
							{m['faq.admin.charCount']({ count: textLength(row.question), max: FAQ_QUESTION_MAX })}
						</p>
						{#if questionError}
							<p id="{qid}-error" class="mt-1 text-xs text-destructive" role="alert">
								{questionLong ? m['faq.admin.tooLong']() : m['faq.admin.questionRequired']()}
							</p>
						{/if}
					</div>

					<div>
						<MarkdownEditor
							id={aid}
							label={`${m['faq.admin.answer']()} ${index + 1}`}
							bind:value={row.answer}
							rows={3}
							placeholder={m['faq.admin.answerPlaceholder']()}
							{disabled}
							describedBy="{aid}-count"
							error={answerError
								? answerLong
									? m['faq.admin.tooLong']()
									: m['faq.admin.answerRequired']()
								: undefined}
						/>
						<p
							id="{aid}-count"
							class={cn('mt-1 text-xs', answerLong ? 'text-destructive' : 'text-muted-foreground')}
						>
							{m['faq.admin.charCount']({ count: textLength(row.answer), max: FAQ_ANSWER_MAX })}
						</p>
					</div>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="flex flex-wrap items-center gap-3">
		<Button
			type="button"
			variant="outline"
			size="sm"
			id="{idPrefix}-add"
			onclick={addRow}
			disabled={disabled || atLimit}
		>
			<Plus class="mr-1 h-4 w-4" aria-hidden="true" />
			{m['faq.admin.add']()}
		</Button>
		{#if atLimit}
			<p class="text-xs text-muted-foreground">
				{m['faq.admin.limitReached']({ max: FAQ_MAX_ENTRIES })}
			</p>
		{/if}
	</div>
</div>
