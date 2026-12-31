<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { RadioGroup, RadioGroupItem } from '$lib/components/ui/radio-group';
	import { Check, Loader2, AlertCircle, CornerDownRight } from '@lucide/svelte';
	import { cn } from '$lib/utils/cn';
	import * as m from '$lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { tick, untrack, type Snippet } from 'svelte';
	import { slide } from 'svelte/transition';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import Sticker from '$lib/components/brand/Sticker.svelte';
	import Turnstile from '$lib/components/auth/Turnstile.svelte';
	import FileUploadQuestion from '$lib/components/questionnaires/FileUploadQuestion.svelte';
	import type { QuestionnaireSchema, QuestionnaireSubmissionSchema } from '$lib/api/generated';
	import { markdownToPlainText } from '$lib/utils/plain-text';
	import {
		FREE_TEXT_MAX_LENGTH,
		QuestionnaireAnswers,
		usesCheckboxes
	} from './questionnaire-answers.svelte';
	import {
		getQuestionsForOption,
		getSectionsForOption,
		optionHasDependents,
		type ConditionalQuestion
	} from '$lib/utils/conditional-questions';

	interface Props {
		questionnaire: QuestionnaireSchema;
		/** Whether the caller's submit mutation is in flight. */
		submitting?: boolean;
		/** Whether the caller's submit mutation has succeeded. */
		submitted?: boolean;
		/** Caller-mapped error line, rendered in the form's error alert. */
		submitError?: string | null;
		/**
		 * Cloudflare Turnstile site key; null/omitted = bot protection off (no widget,
		 * submit not gated). When set, the ready submit carries `turnstile_token`.
		 */
		turnstileSiteKey?: string | null;
		/** Called with a validated submission payload. */
		onSubmit: (payload: QuestionnaireSubmissionSchema) => void;
		onCancel: () => void;
		/** A parent that keeps the answers passes its own. Read once: swap with `{#key}`. */
		answers?: QuestionnaireAnswers;
		submitLabel?: string;
		cancelLabel?: string;
		/**
		 * Keep Submit enabled, and on a submit with missing answers list them above
		 * the form instead of the hint line and the toast.
		 */
		errorSummary?: boolean;
		/** Rendered in the action card, above the buttons. */
		extra?: Snippet;
		/** Heading level of the sections; 3 when the parent has its own h2 per step. */
		sectionLevel?: 2 | 3;
	}

	const {
		questionnaire,
		submitting = false,
		submitted = false,
		submitError = null,
		turnstileSiteKey = null,
		onSubmit,
		onCancel,
		answers: providedAnswers,
		submitLabel,
		cancelLabel,
		errorSummary = false,
		extra,
		sectionLevel = 2
	}: Props = $props();

	const answers = untrack(() => providedAnswers) ?? new QuestionnaireAnswers(() => questionnaire);
	const flattened = $derived(answers.flattened);

	// Set when a local validation pass fails (i.e. before the caller's mutation runs)
	let localError = $state<string | null>(null);
	const displayedError = $derived(localError ?? submitError);

	// Turnstile token (single-use) and widget handle; only used when a site key is configured.
	let turnstileToken = $state('');
	let turnstile = $state<ReturnType<typeof Turnstile> | null>(null);
	// The card leaves under 300px for the normal widget on a 320px phone: use the compact one.
	// Read once at mount: the widget renders once, so a later resize does not re-render it.
	const turnstileSize: 'normal' | 'compact' =
		typeof window !== 'undefined' && window.matchMedia?.('(max-width: 400px)').matches
			? 'compact'
			: 'normal';
	const awaitingTurnstile = $derived(!!turnstileSiteKey && !turnstileToken);

	// The token is spent by ANY ready submit that reached the server. When the caller's
	// mutation settles without success (the form stays open for a retry), fetch a fresh
	// one. Answers live in this component, so nothing is lost.
	let wasSubmitting = false;
	$effect(() => {
		const inFlight = submitting;
		if (wasSubmitting && !inFlight && !submitted) turnstile?.reset();
		wasSubmitting = inFlight;
	});

	// The error summary of `errorSummary` mode: shown by a failed submit, gone once
	// nothing is missing, so that clearing an answer later does not bring it back.
	let summaryRequested = $state(false);
	let summaryHeading = $state<HTMLElement | null>(null);
	const showSummary = $derived(errorSummary && summaryRequested && !answers.allRequiredAnswered);
	$effect(() => {
		if (answers.allRequiredAnswered) summaryRequested = false;
	});

	async function showMissing(): Promise<void> {
		summaryRequested = true;
		await tick();
		summaryHeading?.focus();
	}

	function focusQuestion(event: MouseEvent, questionId: string): void {
		event.preventDefault();
		document
			.getElementById(`question-${questionId}`)
			?.querySelector<HTMLElement>(
				'textarea, [role="radio"], [role="checkbox"], [role="button"], button'
			)
			?.focus();
	}

	/**
	 * Validate the visible mandatory questions and build the submission payload.
	 * Returns `null` when validation fails (per-question errors are set instead).
	 */
	function buildSubmission(): QuestionnaireSubmissionSchema | null {
		if (!answers.validate()) return null;

		return {
			questionnaire_id: questionnaire.id,
			...answers.buildAnswers(),
			status: 'ready' as const,
			...(turnstileSiteKey && turnstileToken ? { turnstile_token: turnstileToken } : {})
		};
	}

	function handleSubmit(e: Event): void {
		e.preventDefault();
		// The summary must also answer a click that comes before the bot check is done.
		if (errorSummary && !answers.validate()) {
			void showMissing();
			return;
		}
		if (awaitingTurnstile) return;
		localError = null;

		const submission = buildSubmission();
		if (!submission) {
			// Mirrors the previous mutation-level failure: toast + inline alert.
			localError = m['questionnaireSubmissionPage.validation_allRequired']();
			toast.error(m['questionnaireSubmissionPage.toast_error_title'](), {
				description: localError
			});
			return;
		}

		onSubmit(submission);
	}

	/**
	 * The landing's QuestionnaireMock look, on theme tokens: rounded option rows
	 * with a purple selected state. Mirrors `polls/PollVoteForm`'s
	 * `optionRowClass` exactly — this is the mock-alignment ledger handoff from
	 * the public-discovery PR, which built the poll side of this pattern and
	 * left the questionnaire side (this component, shared by both PUBLIC
	 * questionnaire routes) for the owning cluster.
	 *
	 * The row IS the `<label>`, so the whole padded box is the hit target the
	 * hover state promises — a padded row that highlights on hover but only
	 * activates on its 16px control is a lie, and a 44px-tall row is the mobile
	 * target we want anyway. Purely markup: the native label/control
	 * association (unchanged `for`/`id`) still drives selection, so keyboard,
	 * screen-reader, and `getByRole('radio'|'checkbox', { name })` behaviour
	 * are untouched.
	 *
	 * The selected fill is `bg-primary/10`, which composites to ~the card
	 * colour, so the label keeps `text-foreground` and the token contract's AA
	 * guarantee; the 2px `border-primary` is >= 3:1 non-text against the card
	 * in both modes (6.99 light / 6.27 dark, hand-verified against `--card`).
	 * Selection is never carried by the fill alone — the radio/checkbox state is.
	 */
	function optionRowClass(selected: boolean): string {
		return cn(
			// Uplift: the mock's rows are chunky sticker pills, not list items —
			// full sticker radius, 44px min target, and a hover LIFT (the poster
			// language is physical). `transition-all` covers the translate.
			'flex min-h-12 cursor-pointer items-center gap-2.5 rounded-xl border-2 px-4 py-2.5 font-bold',
			'transition-all hover:-translate-y-0.5',
			selected
				? 'border-primary bg-primary/10 shadow-poster'
				: 'border-border hover:border-primary/50 hover:shadow-poster'
		);
	}

	/**
	 * The mock's card: a genuinely floating panel on a tinted page, not a
	 * hairline rectangle. `bg-card` rather than a mode-inert `bg-poster-white`
	 * — see the uplift report: in LIGHT mode `--card` IS white, so this is the
	 * mock exactly; in dark mode a hard-white card would strand every nested
	 * control (textarea, checkbox, radio, markdown prose, the file-upload
	 * dropzone) on the wrong surface, and those all read theme tokens.
	 */
	const cardClass = 'rounded-[1.5rem] border-2 border-border bg-card p-6 shadow-poster sm:p-8';
</script>

<!-- Form -->
<form onsubmit={handleSubmit} class="space-y-8">
	{#if showSummary}
		<div
			class="rounded-md border border-destructive bg-destructive/10 p-4 text-destructive"
			role="alert"
		>
			<svelte:element
				this={`h${sectionLevel}`}
				bind:this={summaryHeading}
				tabindex="-1"
				class="font-semibold"
			>
				{m['guestQuestionnaire.missingTitle']()}
			</svelte:element>
			<p class="mt-1 text-sm">{m['guestQuestionnaire.missingBody']()}</p>
			<ul class="mt-2 text-sm">
				{#each answers.missingQuestions as question (question.id)}
					<li>
						<a
							href="#question-{question.id}"
							class="flex min-h-11 items-center break-words py-1 underline underline-offset-4"
							onclick={(event) => focusQuestion(event, question.id)}
						>
							<span class="min-w-0">{markdownToPlainText(question.question)}</span>
						</a>
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	<!-- Non-conditional Sections -->
	{#each flattened.sections
		.filter((s) => !s.depends_on_option_id)
		.sort((a, b) => a.order - b.order) as section, sectionIndex (section.id)}
		<div class={cardClass}>
			<!-- Numbered sticker: pure ornament (aria-hidden) and OUTSIDE the h2,
			     so the heading's accessible name is still exactly section.name.
			     Alternating tint/tilt is the poster's hand-placed feel; rotation
			     stays inside Sticker's [-3, 3] clamp. -->
			<div class="mb-4 flex items-start gap-3">
				<span aria-hidden="true" class="shrink-0">
					<Sticker
						tint={sectionIndex % 2 === 0 ? 'purple' : 'crimson'}
						rotate={sectionIndex % 2 === 0 ? -2 : 2}
						class="text-sm tabular-nums"
					>
						{sectionIndex + 1}
					</Sticker>
				</span>
				<svelte:element this={`h${sectionLevel}`} class="text-2xl font-extrabold leading-tight">
					{section.name}
				</svelte:element>
			</div>
			{#if section.description}
				<div class="mb-6">
					<MarkdownContent content={section.description} class="text-muted-foreground" />
				</div>
			{:else}
				<div class="mb-6"></div>
			{/if}

			<div class="space-y-6">
				{#each section.questions
					.filter((q) => !q.depends_on_option_id)
					.sort((a, b) => a.order - b.order) as question (question.id)}
					{@const isVisible = answers.visibleQuestionIds.has(question.id)}
					{#if isVisible}
						{#if question.type === 'multiple_choice'}
							{@render multipleChoiceQuestion(question, false)}
						{:else if question.type === 'file_upload'}
							{@render fileUploadQuestion(question, false)}
						{:else}
							{@render freeTextQuestion(question, false)}
						{/if}
					{/if}
				{/each}
			</div>
		</div>
	{/each}

	<!-- Top-level questions (not in any section, non-conditional) -->
	{#if flattened.topLevelQuestions.filter((q) => !q.depends_on_option_id).length > 0}
		<div class="space-y-6">
			{#each flattened.topLevelQuestions
				.filter((q) => !q.depends_on_option_id)
				.sort((a, b) => a.order - b.order) as question (question.id)}
				{@const isVisible = answers.visibleQuestionIds.has(question.id)}
				{#if isVisible}
					<div class={cardClass}>
						{#if question.type === 'multiple_choice'}
							{@render multipleChoiceQuestion(question, false)}
						{:else if question.type === 'file_upload'}
							{@render fileUploadQuestion(question, false)}
						{:else}
							{@render freeTextQuestion(question, false)}
						{/if}
					</div>
				{/if}
			{/each}
		</div>
	{/if}

	<!-- Submit row — the mock's action strip: a floating bar, not a hairline
	     divider, so the form ends on the same physical note it started. -->
	<div
		class="flex flex-col items-end gap-3 rounded-[1.5rem] border-2 border-border bg-card p-5 shadow-poster sm:p-6"
	>
		{#if !errorSummary && !answers.allRequiredAnswered}
			<p class="self-start text-sm text-muted-foreground sm:self-end">
				{m['questionnaireSubmissionPage.validation_allRequired']()}
			</p>
		{/if}
		{#if turnstileSiteKey}
			<div class="w-full max-w-full">
				<Turnstile
					bind:this={turnstile}
					siteKey={turnstileSiteKey}
					bind:token={turnstileToken}
					size={turnstileSize}
				/>
			</div>
		{/if}
		{#if extra}
			<div class="w-full">{@render extra()}</div>
		{/if}
		<!-- Narrow screens: the buttons stack full width, so neither overflows the
		     card. From sm up they sit in one right-aligned row. The DOM order (cancel,
		     then submit) is the visual order in both layouts, so focus order matches. -->
		<div class="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-4">
			<Button type="button" variant="outline" size="lg" class="w-full sm:w-auto" onclick={onCancel}>
				{cancelLabel ?? m['questionnaireSubmissionPage.button_cancel']()}
			</Button>
			<Button
				type="submit"
				size="lg"
				class="w-full font-extrabold shadow-poster sm:w-auto"
				disabled={submitting ||
					(!errorSummary && (!answers.allRequiredAnswered || awaitingTurnstile))}
			>
				{#if submitting}
					<Loader2 class="animate-spin" />
					{m['questionnaireSubmissionPage.button_submitting']()}
				{:else if submitted}
					<Check />
					{m['questionnaireSubmissionPage.button_submitted']()}
				{:else}
					{submitLabel ?? m['questionnaireSubmissionPage.button_submit']()}
				{/if}
			</Button>
		</div>
	</div>

	<!-- Error message -->
	{#if displayedError}
		<div
			class="flex items-start gap-3 rounded-md border border-destructive bg-destructive/10 p-4 text-destructive"
			role="alert"
		>
			<AlertCircle class="mt-0.5 h-5 w-5 shrink-0" />
			<div class="flex-1">
				<p class="font-semibold">{m['questionnaireSubmissionPage.error_alert_title']()}</p>
				<p class="mt-1 text-sm">
					{displayedError}
				</p>
			</div>
		</div>
	{/if}
</form>

<!-- Multiple Choice Question Snippet -->
{#snippet multipleChoiceQuestion(question: ConditionalQuestion, isConditional: boolean)}
	{@const useCheckboxes = usesCheckboxes(question)}
	<div
		id="question-{question.id}"
		class={cn('space-y-3', isConditional && 'border-l-2 border-primary/30 pl-4')}
	>
		<div class="flex items-start gap-2">
			{#if isConditional}
				<CornerDownRight class="mt-1 h-4 w-4 shrink-0 text-primary/60" aria-hidden="true" />
			{/if}
			<div class="flex-1">
				<Label id="question-{question.id}-label" class="text-base font-bold">
					<!-- `inline`: MarkdownContent renders a block <div>, which pushed the
					     required asterisk onto its own line. -->
					<MarkdownContent content={question.question} inline={true} class="inline" />
					{#if question.is_mandatory}
						<span class="text-destructive" aria-hidden="true">*</span>
						<span class="sr-only">{m['questionnaireSubmissionPage.requiredSr']()}</span>
					{/if}
				</Label>
				{#if question.hint}
					<MarkdownContent content={question.hint} class="mt-1 text-sm text-muted-foreground" />
				{/if}
			</div>
		</div>

		{#if useCheckboxes}
			<div
				class="space-y-2"
				role="group"
				aria-labelledby="question-{question.id}-label"
				aria-describedby={answers.errors.has(question.id) ? `${question.id}-error` : undefined}
			>
				{#each question.options || [] as option (option.id)}
					<div class="space-y-2">
						<label
							for="{question.id}-{option.id}"
							class={optionRowClass(answers.isOptionSelected(question.id, option.id))}
						>
							<Checkbox
								id="{question.id}-{option.id}"
								checked={answers.isOptionSelected(question.id, option.id)}
								onCheckedChange={(checked) =>
									answers.setMultipleChoice(question.id, option.id, !!checked, true)}
							/>
							<span
								class="min-w-0 flex-1 text-sm font-bold leading-tight [overflow-wrap:anywhere] peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
							>
								{option.option}
							</span>
						</label>
						<!-- Conditional questions/sections for this option -->
						{@render conditionalContent(option.id, question.id)}
					</div>
				{/each}
			</div>
		{:else}
			<!-- Radio buttons for single answer (only when 2+ options) -->
			<RadioGroup
				aria-labelledby="question-{question.id}-label"
				required={question.is_mandatory}
				value={answers.multipleChoiceAnswer(question.id)[0] || ''}
				onValueChange={(value: string) =>
					answers.setMultipleChoice(question.id, value, true, false)}
				aria-invalid={answers.errors.has(question.id) ? true : undefined}
				aria-describedby={answers.errors.has(question.id) ? `${question.id}-error` : undefined}
			>
				{#each question.options || [] as option (option.id)}
					<div class="space-y-2">
						<Label
							for="{question.id}-{option.id}"
							class={optionRowClass(answers.isOptionSelected(question.id, option.id))}
						>
							<RadioGroupItem value={option.id} id="{question.id}-{option.id}" />
							<span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{option.option}</span>
						</Label>
						<!-- Conditional questions/sections for this option -->
						{@render conditionalContent(option.id, question.id)}
					</div>
				{/each}
			</RadioGroup>
		{/if}

		{#if answers.errors.has(question.id)}
			<p id="{question.id}-error" class="text-sm text-destructive">
				{answers.errors.get(question.id)}
			</p>
		{/if}
	</div>
{/snippet}

<!-- Free Text Question Snippet -->

<!-- File Upload Question Snippet -->
{#snippet fileUploadQuestion(question: ConditionalQuestion, isConditional: boolean)}
	<div
		id="question-{question.id}"
		class={cn('space-y-2', isConditional && 'border-l-2 border-primary/30 pl-4')}
	>
		<div class="flex items-start gap-2">
			{#if isConditional}
				<CornerDownRight class="mt-1 h-4 w-4 shrink-0 text-primary/60" aria-hidden="true" />
			{/if}
			<div class="flex-1">
				<!-- FileUploadQuestion renders its file input with id `file-upload-<questionId>` -->
				<Label
					id="question-{question.id}-label"
					for="file-upload-{question.id}"
					class="text-base font-bold"
				>
					<!-- `inline`: MarkdownContent renders a block <div>, which pushed the
					     required asterisk onto its own line. -->
					<MarkdownContent content={question.question} inline={true} class="inline" />
					{#if question.is_mandatory}
						<span class="text-destructive" aria-hidden="true">*</span>
						<span class="sr-only">{m['questionnaireSubmissionPage.requiredSr']()}</span>
					{/if}
				</Label>
				{#if question.hint}
					<MarkdownContent content={question.hint} class="mt-1 text-sm text-muted-foreground" />
				{/if}
			</div>
		</div>

		<!-- The upload button has a generic name: the group says which question it is for. -->
		<div role="group" aria-labelledby="question-{question.id}-label">
			<FileUploadQuestion
				questionId={question.id}
				selectedFiles={answers.fileAnswer(question.id)}
				accept={question.allowed_mime_types?.join(',') || '*/*'}
				maxSize={question.max_file_size || 10 * 1024 * 1024}
				maxFiles={question.max_files || 1}
				required={question.is_mandatory}
				error={answers.errors.get(question.id)}
				onFilesChange={(files) => answers.setFiles(question.id, files)}
			/>
		</div>
	</div>
{/snippet}

{#snippet freeTextQuestion(question: ConditionalQuestion, isConditional: boolean)}
	<div
		id="question-{question.id}"
		class={cn('space-y-2', isConditional && 'border-l-2 border-primary/30 pl-4')}
	>
		<div class="flex items-start gap-2">
			{#if isConditional}
				<CornerDownRight class="mt-1 h-4 w-4 shrink-0 text-primary/60" aria-hidden="true" />
			{/if}
			<div class="flex-1">
				<Label for={question.id} class="text-base font-bold">
					<!-- `inline`: MarkdownContent renders a block <div>, which pushed the
					     required asterisk onto its own line. -->
					<MarkdownContent content={question.question} inline={true} class="inline" />
					{#if question.is_mandatory}
						<span class="text-destructive" aria-hidden="true">*</span>
						<span class="sr-only">{m['questionnaireSubmissionPage.requiredSr']()}</span>
					{/if}
				</Label>
				{#if question.hint}
					<MarkdownContent content={question.hint} class="mt-1 text-sm text-muted-foreground" />
				{/if}
			</div>
		</div>

		<!-- AI Evaluation Warning. Both branches share the same `warning` tone
		     (there is no `--warning` token — `border-highlight bg-highlight/10`
		     is the audited pair); the copy, not the tint, distinguishes automatic
		     from hybrid. Heading/lead text stays `text-foreground` per the dark
		     `--destructive`-style trap for `--highlight` too — only the icon
		     carries the tone. -->
		{#if questionnaire.evaluation_mode === 'automatic'}
			<div
				class="flex items-start gap-2 rounded-md border border-highlight bg-highlight/10 p-3 text-sm text-foreground"
				role="status"
			>
				<AlertCircle
					class="mt-0.5 h-4 w-4 shrink-0 text-highlight-foreground dark:text-highlight"
					aria-hidden="true"
				/>
				<p>{m['questionnaireSubmissionPage.aiWarning_automatic']()}</p>
			</div>
		{:else if questionnaire.evaluation_mode === 'hybrid'}
			<div
				class="flex items-start gap-2 rounded-md border border-highlight bg-highlight/10 p-3 text-sm text-foreground"
				role="status"
			>
				<AlertCircle
					class="mt-0.5 h-4 w-4 shrink-0 text-highlight-foreground dark:text-highlight"
					aria-hidden="true"
				/>
				<p>{m['questionnaireSubmissionPage.aiWarning_hybrid']()}</p>
			</div>
		{/if}

		<Textarea
			id={question.id}
			aria-required={question.is_mandatory}
			aria-invalid={answers.errors.has(question.id) ? true : undefined}
			aria-describedby={answers.errors.has(question.id) ? `${question.id}-error` : undefined}
			value={answers.freeTextAnswer(question.id)}
			oninput={(e) => answers.setFreeText(question.id, e.currentTarget.value)}
			placeholder={m['questionnaireSubmissionPage.textarea_placeholder']()}
			class={cn(answers.errors.has(question.id) && 'border-destructive')}
			rows={4}
			maxlength={FREE_TEXT_MAX_LENGTH}
		/>
		<p class="text-xs text-muted-foreground">
			{m['questionnaireSubmissionPage.characterCount']({
				count: answers.freeTextAnswer(question.id).length
			})}
		</p>
		{#if answers.errors.has(question.id)}
			<p id="{question.id}-error" class="text-sm text-destructive">
				{answers.errors.get(question.id)}
			</p>
		{/if}
	</div>
{/snippet}

<!-- Conditional Content (questions/sections that appear when an option is selected) -->
{#snippet conditionalContent(optionId: string, parentQuestionId: string)}
	{#if optionHasDependents(flattened, optionId) && answers.isOptionSelected(parentQuestionId, optionId)}
		<div transition:slide={{ duration: 200 }} class="mt-3 space-y-4">
			<!-- Conditional questions for this option -->
			{#each getQuestionsForOption(flattened, optionId).sort((a, b) => a.order - b.order) as conditionalQ (conditionalQ.id)}
				{#if conditionalQ.type === 'multiple_choice'}
					{@render multipleChoiceQuestion(conditionalQ, true)}
				{:else if conditionalQ.type === 'free_text'}
					{@render freeTextQuestion(conditionalQ, true)}
				{:else if conditionalQ.type === 'file_upload'}
					{@render fileUploadQuestion(conditionalQ, true)}
				{/if}
			{/each}

			<!-- Conditional sections for this option -->
			{#each getSectionsForOption(flattened, optionId).sort((a, b) => a.order - b.order) as conditionalSection (conditionalSection.id)}
				<div class="ml-4 rounded-2xl border-2 border-primary/30 bg-primary/5 p-5">
					<svelte:element this={`h${sectionLevel + 1}`} class="mb-2 text-lg font-extrabold">
						{conditionalSection.name}
					</svelte:element>
					{#if conditionalSection.description}
						<div class="mb-4">
							<MarkdownContent
								content={conditionalSection.description}
								class="text-sm text-muted-foreground"
							/>
						</div>
					{/if}
					<div class="space-y-4">
						<!-- A question with its own condition is shown under its option, not here. -->
						{#each conditionalSection.questions
							.filter((q) => !q.depends_on_option_id)
							.sort((a, b) => a.order - b.order) as sectionQ (sectionQ.id)}
							{#if sectionQ.type === 'multiple_choice'}
								{@render multipleChoiceQuestion(sectionQ, true)}
							{:else if sectionQ.type === 'free_text'}
								{@render freeTextQuestion(sectionQ, true)}
							{:else if sectionQ.type === 'file_upload'}
								{@render fileUploadQuestion(sectionQ, true)}
							{/if}
						{/each}
					</div>
				</div>
			{/each}
		</div>
	{/if}
{/snippet}
