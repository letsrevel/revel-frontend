<script lang="ts">
	import type { PageData } from './$types';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { eventpublicattendanceSubmitQuestionnaire } from '$lib/api';
	import { Button } from '$lib/components/ui/button';
	import { ArrowLeft, Check } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import LogoChip from '$lib/components/brand/LogoChip.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import QuestionnaireFillForm from '$lib/components/questionnaires/QuestionnaireFillForm.svelte';
	import type { QuestionnaireSubmissionSchema } from '$lib/api/generated';
	import {
		passQuestionnaireReturnUrl,
		isPassPageReturnTarget,
		withSearchParam,
		QUESTIONNAIRE_RETURN_PARAM
	} from '$lib/utils/internal-return-url';
	import { seriesPassQueryKeys } from '$lib/queries/series-passes';

	interface Props {
		data: PageData;
	}

	const { data }: Props = $props();

	// Set once the questionnaire is submitted and no evaluation is required — the user is
	// admitted immediately, so we show an inline confirmation instead of redirecting. (#441)
	let autoAccepted = $state(false);
	const isTicketed = $derived(!!data.event.requires_ticket);
	const eventUrl = $derived(`/events/${data.event.organization.slug}/${data.event.slug}`);
	const queryClient = useQueryClient();
	// Where the buyer started when a flow outside the event page sent them here
	// (a series pass asking for admission questionnaires, #1175). Same-origin and
	// allow-listed to event/series/pass pages; anything else (and the ordinary
	// event-page route) is null and falls back to the event page.
	const returnUrl = $derived(passQuestionnaireReturnUrl());
	// The pass page reads this one-shot signal to say what happened and move focus.
	const doneReturnUrl = $derived(
		returnUrl ? withSearchParam(returnUrl, QUESTIONNAIRE_RETURN_PARAM, 'done') : null
	);
	const backLabel = $derived(
		isPassPageReturnTarget(returnUrl)
			? m['questionnaireSubmissionPage.backToPass']()
			: m['questionnaireSubmissionPage.backToEvent']()
	);

	// Submission mutation
	const submitMutation = createMutation(() => ({
		mutationFn: async (submission: QuestionnaireSubmissionSchema) => {
			const { data: result, error } = await eventpublicattendanceSubmitQuestionnaire({
				path: {
					event_id: data.event.id,
					questionnaire_id: data.questionnaire.id
				},
				body: submission
			});

			if (error || !result) {
				// Prefer the backend's localized `detail` (e.g. a failed bot check, a
				// closed deadline) over the generic line.
				const detail =
					error && typeof error === 'object' && 'detail' in error ? error.detail : null;
				throw new Error(
					typeof detail === 'string' && detail
						? detail
						: m['questionnaireSubmissionPage.error_submitFailed']()
				);
			}

			return result;
		},
		onSuccess: (result) => {
			// A pass's quote lists the questionnaires still missing: it changed.
			void queryClient.invalidateQueries({ queryKey: seriesPassQueryKeys.allQuotes });
			// The submit endpoint always returns a submission response; evaluation (when needed)
			// runs asynchronously. `requires_evaluation === false` means the user is admitted
			// immediately with no review.
			const requiresEvaluation =
				'requires_evaluation' in result ? result.requires_evaluation : true;

			if (!requiresEvaluation) {
				// No review needed — surface an inline "you're in, go buy/RSVP" confirmation
				// instead of silently redirecting.
				autoAccepted = true;
				return;
			}

			// Evaluation is pending — the organizers (or AI) will review the responses.
			toast.info(m['questionnaireSubmissionPage.toast_pending_title'](), {
				description: m['questionnaireSubmissionPage.toast_pending_description']()
			});
			if (returnUrl) {
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- sanitized same-origin path
				goto(withSearchParam(returnUrl, QUESTIONNAIRE_RETURN_PARAM, 'pending'), {
					invalidateAll: true
				});
				return;
			}
			goto(
				resolve('/(public)/events/[org_slug]/[event_slug]', {
					org_slug: data.event.organization.slug,
					event_slug: data.event.slug
				})
			);
		},
		onError: (error: Error) => {
			toast.error(m['questionnaireSubmissionPage.toast_error_title'](), {
				description: error.message || m['questionnaireSubmissionPage.toast_error_description']()
			});
		}
	}));

	const submitError = $derived(
		submitMutation.isError
			? submitMutation.error?.message || m['questionnaireSubmissionPage.error_alert_description']()
			: null
	);

	function goBackToEvent() {
		if (returnUrl) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- sanitized same-origin path
			goto(returnUrl);
			return;
		}
		goto(
			resolve('/(public)/events/[org_slug]/[event_slug]', {
				org_slug: data.event.organization.slug,
				event_slug: data.event.slug
			})
		);
	}
</script>

<svelte:head>
	<title
		>{m['questionnaireSubmissionPage.pageTitle']({
			questionnaireName: data.questionnaire.name,
			eventName: data.event.name
		})}</title
	>
</svelte:head>

<!--
	Color-block header band (uplift prototype). `bg-secondary` at FULL strength,
	not a wash: `--secondary` is the periwinkle chip in light and a deep indigo
	in dark, and `secondary` / `secondary-foreground` is an audit-enforced pair
	in both modes — so the band is a real poster panel that still respects the
	light/dark axis. The form below is pulled up over its bottom edge so the
	cards visibly FLOAT on the band instead of following it.
-->
<div class="bg-background">
	<section class="bg-secondary text-secondary-foreground">
		<div class="container relative mx-auto max-w-3xl px-4 pb-20 pt-8">
			<!-- Sticker-chip rule: the org's own logo, or nothing at all. Pinned
			     top-right, so the PageHeader below carries `md:pr-24` to keep a
			     long title from running under it (the chip is aria-hidden
			     ornament; the title must never be the thing that yields). -->
			<LogoChip
				class="absolute right-4 top-6 hidden md:block"
				logo={data.event.organization.logo}
				logoThumbnail={data.event.organization.logo_thumbnail_url}
			/>
			<!-- eslint-disable svelte/no-navigation-without-resolve -- returnUrl is a sanitized same-origin path -->
			<a
				href={returnUrl ??
					resolve('/(public)/events/[org_slug]/[event_slug]', {
						org_slug: data.event.organization.slug,
						event_slug: data.event.slug
					})}
				class="mb-5 inline-flex items-center gap-2 text-sm font-bold underline-offset-4 hover:underline"
			>
				<ArrowLeft class="h-4 w-4" />
				{backLabel}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			<PageHeader
				volume="poster"
				onBand
				kicker={data.event.name}
				title={data.questionnaire.name}
				subtitle={m['questionnaireSubmissionPage.subtitle']({ eventName: data.event.name })}
				class="md:pr-24"
			/>
			{#if data.questionnaire.description}
				<div class="mt-6 rounded-[1.25rem] border-2 border-border bg-card p-5 shadow-poster">
					<MarkdownContent content={data.questionnaire.description} />
				</div>
			{/if}
		</div>
	</section>

	<div class="container mx-auto -mt-12 max-w-3xl px-4 pb-16">
		{#if autoAccepted}
			<!-- Auto-accepted: no evaluation needed, the user is admitted immediately (#441) -->
			<div role="status">
				<EmptyState
					level={2}
					tone="success"
					icon={Check}
					title={m['questionnaireSubmissionPage.accepted_title']()}
					body={returnUrl
						? m['questionnaireSubmissionPage.accepted_description_return']()
						: isTicketed
							? m['questionnaireSubmissionPage.accepted_description_ticket']()
							: m['questionnaireSubmissionPage.accepted_description_rsvp']()}
				>
					{#snippet action()}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- returnUrl is sanitized -->
						<Button href={doneReturnUrl ?? eventUrl}>
							{#if returnUrl}
								{m['questionnaireSubmissionPage.accepted_cta_return']()}
							{:else if isTicketed}
								{m['questionnaireSubmissionPage.accepted_cta_ticket']()}
							{:else}
								{m['questionnaireSubmissionPage.accepted_cta_rsvp']()}
							{/if}
						</Button>
					{/snippet}
				</EmptyState>
			</div>
		{:else}
			<QuestionnaireFillForm
				questionnaire={data.questionnaire}
				submitting={submitMutation.isPending}
				submitted={submitMutation.isSuccess}
				{submitError}
				turnstileSiteKey={data.turnstileSiteKey}
				onSubmit={(payload) => submitMutation.mutate(payload)}
				onCancel={goBackToEvent}
			/>
		{/if}
	</div>
</div>
