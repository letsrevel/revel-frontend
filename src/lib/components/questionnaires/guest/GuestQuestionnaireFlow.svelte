<script lang="ts">
	/**
	 * The questionnaires of an event for a visitor without an account: one step per
	 * questionnaire, then the contact data, then "check your email".
	 */
	import { onMount, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as m from '$lib/paraglide/messages.js';
	import type { QuestionnaireSchema } from '$lib/api/generated/types.gen';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import { AlertCircle, MailCheck } from '@lucide/svelte';
	import { loginHrefFor } from '$lib/utils/safe-redirect';
	import QuestionnaireFillForm from '../QuestionnaireFillForm.svelte';
	import GuestContactStep from './GuestContactStep.svelte';
	import GuestDraftNotice from './GuestDraftNotice.svelte';
	import GuestQuestionnaireNotice from './GuestQuestionnaireNotice.svelte';
	import { GuestFlow, type GuestFlowEvent, type SendOutcome } from './guest-flow.svelte';

	interface Props {
		event: GuestFlowEvent;
		questionnaires: QuestionnaireSchema[];
		eventToken: string | null;
		turnstileSiteKey: string | null;
	}

	const { event, questionnaires, eventToken, turnstileSiteKey }: Props = $props();

	// The flow keeps the answers, so it is made once. Swap the event with `{#key}`.
	const flow = untrack(
		() =>
			new GuestFlow({
				event,
				questionnaires,
				eventToken,
				turnstileSiteKey: () => turnstileSiteKey
			})
	);

	const eventUrl = $derived(
		resolve('/(public)/events/[org_slug]/[event_slug]', {
			org_slug: event.organization.slug,
			event_slug: event.slug
		})
	);
	const loginHref = $derived(loginHrefFor(flow.returnTo(page.url)));
	const accountLoginHref = $derived(
		loginHrefFor(flow.returnTo(page.url), { email: flow.identity.email })
	);
	const questionnaire = $derived(flow.questionnaire);
	const skipped = $derived(!!questionnaire && flow.skipped.has(questionnaire.id));

	/** The heading of the current step, or of what replaced the steps. */
	let heading = $state<HTMLElement | null>(null);

	async function focusHeading(): Promise<void> {
		await tick();
		heading?.focus({ preventScroll: true });
		heading?.scrollIntoView?.({ block: 'start' });
	}

	function go(step: number): void {
		flow.goTo(step);
		void focusHeading();
	}

	function back(): void {
		if (flow.step > 0) go(flow.step - 1);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above
		else void goto(eventUrl);
	}

	function leaveOut(id: string): void {
		flow.setSkipped(id, true);
		go(flow.step + 1);
	}

	function answerInstead(id: string): void {
		flow.setSkipped(id, false);
		void focusHeading();
	}

	function discard(): void {
		flow.discard();
		void focusHeading();
	}

	async function send(): Promise<SendOutcome> {
		const outcome = await flow.send();
		if (outcome === 'sent' || outcome === 'closed' || outcome === 'moved') void focusHeading();
		return outcome;
	}

	onMount(() => {
		flow.restore();
		return () => flow.flush();
	});

	// Reading the draft makes this run after each change.
	$effect(() => {
		if (!flow.ready) return;
		void flow.draft;
		untrack(() => flow.scheduleSave());
	});

	const headingClass = 'scroll-mt-24 break-words text-2xl font-extrabold leading-tight';
	const cardClass = 'rounded-[1.5rem] border-2 border-border bg-card p-5 shadow-poster sm:p-8';
</script>

<svelte:window onpagehide={() => flow.flush()} />
<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState === 'hidden') flow.flush();
	}}
/>

<!-- Always here: a live region announces only what changes inside it. -->
<p role="status" class="sr-only">
	{flow.restored && !flow.notice && flow.sentTo === null
		? m['guestQuestionnaire.draftRestored']()
		: ''}
</p>

{#if flow.notice}
	<div bind:this={heading} tabindex="-1" class="scroll-mt-24">
		<GuestQuestionnaireNotice state={flow.notice} {eventUrl} />
	</div>
{:else if flow.sentTo !== null}
	<div bind:this={heading} tabindex="-1" class="scroll-mt-24">
		<EmptyState
			level={2}
			tone="success"
			icon={MailCheck}
			title={m['guestQuestionnaire.checkEmailTitle']()}
			class="[overflow-wrap:anywhere]"
		>
			{#snippet action()}
				<div class="flex w-full min-w-0 flex-col items-center gap-3">
					<p class="w-full max-w-md text-sm">
						{m['guestQuestionnaire.checkEmailBody']({ email: flow.sentTo ?? '' })}
					</p>
					<p class="max-w-md text-sm text-muted-foreground">
						{m['guestQuestionnaire.checkEmailSpam']()}
					</p>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
					<Button size="lg" class="w-full sm:w-auto" href={eventUrl}>
						{m['guestQuestionnaire.backToEvent']()}
					</Button>
				</div>
			{/snippet}
		</EmptyState>
	</div>
{:else}
	<div class="space-y-4">
		{#if flow.restored}
			<GuestDraftNotice onDiscard={discard} />
		{/if}

		{#if questionnaire}
			<div class={cardClass}>
				<h2 bind:this={heading} tabindex="-1" class={headingClass}>
					{#if flow.total > 1}
						<span class="block text-sm font-bold uppercase tracking-[0.12em] text-muted-foreground">
							{m['guestQuestionnaire.stepOf']({ current: flow.step + 1, total: flow.total })}
						</span>
					{/if}
					{questionnaire.name}
				</h2>
				{#if questionnaire.description}
					<div class="mt-3 min-w-0 break-words">
						<MarkdownContent content={questionnaire.description} />
					</div>
				{/if}
				{#if flow.total > 1 && !skipped}
					<Button
						type="button"
						variant="outline"
						class="mt-4 h-auto min-h-11 w-full whitespace-normal sm:w-auto"
						onclick={() => leaveOut(questionnaire.id)}
					>
						{m['guestQuestionnaire.alreadyAnswered']()}
					</Button>
				{/if}
				{#if skipped}
					<p class="mt-4 text-sm">{m['guestQuestionnaire.alreadyAnsweredNote']()}</p>
					<Button
						type="button"
						variant="outline"
						class="mt-3 h-auto min-h-11 w-full whitespace-normal sm:w-auto"
						onclick={() => answerInstead(questionnaire.id)}
					>
						{m['guestQuestionnaire.answerInstead']()}
					</Button>
				{/if}
			</div>

			{#if flow.refusal}
				<Alert variant="destructive" class="bg-card">
					<AlertCircle class="h-4 w-4" aria-hidden="true" />
					<AlertDescription class="break-words">{flow.refusal}</AlertDescription>
				</Alert>
			{/if}

			{#if skipped}
				<div class="flex flex-col gap-3 sm:flex-row sm:justify-end">
					<Button
						type="button"
						variant="outline"
						size="lg"
						class="w-full bg-card sm:w-auto"
						onclick={back}
					>
						{m['guestQuestionnaire.back']()}
					</Button>
					<Button
						type="button"
						size="lg"
						class="w-full font-extrabold shadow-poster sm:w-auto"
						onclick={() => go(flow.step + 1)}
					>
						{m['guestQuestionnaire.next']()}
					</Button>
				</div>
			{:else}
				{#key questionnaire.id}
					<div class="min-w-0 break-words">
						<QuestionnaireFillForm
							{questionnaire}
							answers={flow.answers(questionnaire.id)}
							errorSummary
							sectionLevel={3}
							submitLabel={m['guestQuestionnaire.next']()}
							cancelLabel={m['guestQuestionnaire.back']()}
							onSubmit={() => go(flow.step + 1)}
							onCancel={back}
						/>
					</div>
				{/key}
			{/if}
		{:else}
			<div class={cardClass}>
				<h2 bind:this={heading} tabindex="-1" class={headingClass}>
					{m['guestQuestionnaire.contactStepTitle']()}
				</h2>
				<p class="mt-3 text-sm">{m['guestQuestionnaire.contactStepIntro']()}</p>
				{#if flow.contactReloaded}
					<p class="mt-2 text-sm text-muted-foreground">
						{m['guestQuestionnaire.contactAfterReload']()}
					</p>
				{/if}
			</div>
			<GuestContactStep {flow} {turnstileSiteKey} {accountLoginHref} onBack={back} onSend={send} />
		{/if}

		<p class="flex flex-wrap items-center justify-center gap-x-2 text-sm">
			<span>{m['guestQuestionnaire.haveAccount']()}</span>
			<!-- eslint-disable svelte/no-navigation-without-resolve -- built by loginHrefFor() -->
			<a
				href={loginHref}
				class="inline-flex min-h-11 min-w-11 items-center font-bold underline underline-offset-4"
			>
				{m['guestQuestionnaire.logIn']()}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</p>
	</div>
{/if}
