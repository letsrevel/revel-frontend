<script lang="ts">
	import type { PageData } from './$types';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
	import { memembershipquestionnaireSubmitMembershipQuestionnaire } from '$lib/api';
	import type {
		MembershipEligibilitySchema,
		QuestionnaireSubmissionSchema
	} from '$lib/api/generated/types.gen';
	import { withReturnUrl } from '$lib/utils/safe-redirect';
	import {
		isEventReturnUrl,
		isMembershipReturnTarget,
		safeInternalReturnUrl
	} from '$lib/utils/internal-return-url';
	import { nestedEventReturnUrl, tierIdFromReturnUrl } from '$lib/utils/questionnaire-join';
	import { isInstantJoinVerdict, joinsOnQuestionnaireApproval } from '$lib/utils/membership-flow';
	import {
		getApplicationPendingMessage,
		getMembershipStatusMessage
	} from '$lib/utils/membership-eligibility';
	import { createPollWhile } from '$lib/utils/poll-while.svelte';
	import { joinEligibilityQueryOptions } from '$lib/queries/join-eligibility';
	import { createApplyMutation } from '$lib/components/organization/membership/apply-mutation.svelte';
	import { authStore } from '$lib/stores/auth.svelte';
	import { Button } from '$lib/components/ui/button';
	import {
		ArrowLeft,
		Check,
		CheckCircle2,
		ClipboardList,
		Clock,
		Loader2,
		RefreshCw
	} from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import LogoChip from '$lib/components/brand/LogoChip.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import MembershipProfileStep from '$lib/components/organization/membership/MembershipProfileStep.svelte';
	import QuestionnaireFillForm from '$lib/components/questionnaires/QuestionnaireFillForm.svelte';

	interface Props {
		data: PageData;
	}

	const { data }: Props = $props();

	/**
	 * The 200 payload is an UNDISCRIMINATED union of `QuestionnaireSubmissionResponseSchema`
	 * and `QuestionnaireEvaluationForUserSchema`. Inferred from the SDK function rather than
	 * imported: the generated response alias is name-hashed and rotates on every regen.
	 */
	type SubmitResult = NonNullable<
		Awaited<ReturnType<typeof memembershipquestionnaireSubmitMembershipQuestionnaire>>['data']
	>;

	/**
	 * Whether this submission ALREADY clears the questionnaire gate — i.e. nothing
	 * is owed and nobody will "review" it.
	 *
	 * The load-bearing signal is `requires_evaluation === false`, and it is the
	 * backend's own contract, not a guess: `resolve_requires_evaluation`
	 * (`questionnaires/schema.py`) documents `False` as "the submission grants
	 * access without any evaluation (LLM or human), so consumers must not display
	 * it as pending". `true` is genuinely undecidable here — the controller queues
	 * the grader on commit (`transaction.on_commit(evaluate_….delay)`), so at
	 * response time even an AUTOMATIC questionnaire has no verdict yet, and the
	 * pending copy is the only honest thing to say.
	 *
	 * The `'submission' in result` narrow covers the evaluation side of the
	 * declared union. It is DEFENSIVE: `submit_membership_questionnaire` returns
	 * `QuestionnaireSubmissionResponseSchema.from_orm(...)` on every path today, so
	 * that side is unreachable on this endpoint — but the response model admits it,
	 * and an inline `approved` score would mean the same "gate cleared" outcome.
	 *
	 * Clearing the gate is NOT joining: the org CTA turns back into a plain "Join"
	 * and the application is still owed. Both the panel and the toast below are
	 * worded to promise exactly that much.
	 */
	function isAutoAccepted(result: SubmitResult): boolean {
		if ('submission' in result) {
			return result.status === 'approved';
		}
		return !result.requires_evaluation;
	}

	const returnUrl = $derived(safeInternalReturnUrl());
	// A returnUrl that already is the membership page (the tier links send the
	// applicant there, anchor included) is the destination itself; wrapping it in
	// another `?returnUrl=` would point the page back at itself.
	const membershipHref = $derived(
		isMembershipReturnTarget(returnUrl, data.organization.slug) && returnUrl
			? returnUrl
			: withReturnUrl(
					resolve('/(public)/org/[slug]/membership', { slug: data.organization.slug }),
					returnUrl
				)
	);

	const queryClient = useQueryClient();
	const accessToken = $derived(authStore.accessToken);

	// Set once the questionnaire is submitted and no review is pending — the user can
	// carry on joining right away, so we confirm inline instead of redirecting.
	let autoAccepted = $state(false);
	// Set after a submit that an evaluation will judge, on a tier that this
	// questionnaire joins at once (BE #1834): the page waits here for the verdict.
	let awaitingJoin = $state(false);
	// When the waiting began: a verdict fetched before it predates the submission.
	let waitingSince = 0;
	/**
	 * The first fresh verdict that is no longer "under evaluation", latched so a
	 * later refetch cannot flip the panel back. Any such verdict ends the wait:
	 * a join, a refusal (a cooldown, or `submit_questionnaire` when a retake is
	 * allowed at once), or an earlier gate such as `complete_profile`, which
	 * hides the evaluation from this page for as long as it blocks.
	 */
	let settled = $state<MembershipEligibilitySchema | null>(null);

	const submitMutation = createMutation(() => ({
		mutationFn: async (submission: QuestionnaireSubmissionSchema): Promise<SubmitResult> => {
			const res = await memembershipquestionnaireSubmitMembershipQuestionnaire({
				path: {
					slug: data.organization.slug,
					questionnaire_id: data.questionnaire.id
				},
				body: submission,
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			// hey-api resolves rather than throws — a missing payload is a failure
			// even when no error body came back.
			//
			// The 400 channel is `ErrorDetail` since backend #824 (it was declared
			// `ResponseMessage`, but `{message}` was never what the endpoint actually
			// emitted — `.message` read `undefined` at runtime). The retake policy
			// answers on `detail` with actionable, backend-localized copy ("already
			// submitted", "max attempts reached", "cannot be retaken", "retry after
			// …"). Prefer it: the generic fallback would tell the user to try again
			// when they simply cannot.
			if (res.error || !res.data) {
				const detail =
					res.error && typeof res.error === 'object' && 'detail' in res.error
						? res.error.detail
						: null;
				throw new Error(
					typeof detail === 'string' && detail
						? detail
						: m['membershipQuestionnairePage.submitError']()
				);
			}
			return res.data;
		},
		onSuccess: (result) => {
			// Either outcome moves the join verdict on (questionnaire → apply/waiting).
			queryClient.invalidateQueries({
				queryKey: ['org', data.organization.slug, 'join-eligibility']
			});

			if (isAutoAccepted(result)) {
				// Distinct copy, not the generic pendingToast: nothing is queued at
				// all here, so even the neutral "we'll let you know once it's been
				// evaluated" would be false. Says "passed / continue joining" —
				// never "you're a member".
				toast.success(m['membershipQuestionnairePage.acceptedToast']());
				autoAccepted = true;
				return;
			}

			if (joinsHere) {
				// The evaluation may join the person (an automatic grade takes seconds,
				// a staff review days). Stay here, say so and watch the verdict.
				waitingSince = Date.now();
				awaitingJoin = true;
				return;
			}

			toast.info(
				joinsHere
					? m['membershipQuestionnairePage.pendingJoinsToast']()
					: m['membershipQuestionnairePage.pendingToast']()
			);
			if (returnUrl) {
				// Back to returnUrl: usually the org membership page, which is the extra
				// hop on purpose (membership is required before the event; its nested
				// returnUrl keeps the event round trip). Invalidate so eligibility
				// reloads and shows the pending state.
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- sanitized same-origin path
				goto(returnUrl, { invalidateAll: true });
			} else {
				goto(resolve('/(public)/org/[slug]', { slug: data.organization.slug }));
			}
		},
		onError: (error: Error) => {
			toast.error(error.message || m['membershipQuestionnairePage.submitError']());
		}
	}));

	const submitError = $derived(
		submitMutation.isError
			? (submitMutation.error?.message ?? m['membershipQuestionnairePage.submitError']())
			: null
	);

	// The tier the applicant came from. The anchor is only a hint: it counts only
	// when the org's own tier list has that id.
	const hintedTier = $derived.by(() => {
		const id = tierIdFromReturnUrl(returnUrl);
		return id ? (data.tiers.find((tier) => tier.id === id) ?? null) : null;
	});
	// The tier the join step is about: the hinted one, or the org's only tier.
	// A hint that names no real tier is not replaced by a guess.
	const askTier = $derived(
		hintedTier ??
			(!tierIdFromReturnUrl(returnUrl) && data.tiers.length === 1 ? data.tiers[0] : null)
	);
	// Accepting this questionnaire joins the person at once (BE #1834).
	const joinsHere = $derived(
		!!askTier &&
			askTier.questionnaire_id === data.questionnaire.id &&
			joinsOnQuestionnaireApproval(
				{
					questionnaire_id: askTier.questionnaire_id,
					requires_approval: askTier.requires_approval,
					plans: askTier.has_plans ? [true] : []
				},
				data.tiers.length
			)
	);
	// A tier with plans needs payment details, so it is never joined from here.
	const joinableHere = $derived(
		!!hintedTier && !hintedTier.has_plans && !hintedTier.requires_approval
	);
	const sendsApplication = $derived(
		!!hintedTier && !hintedTier.has_plans && hintedTier.requires_approval
	);

	const verdictQuery = createQuery(() =>
		joinEligibilityQueryOptions({
			organizationSlug: data.organization.slug,
			tierId: askTier?.id ?? null,
			accessToken,
			enabled: (autoAccepted || awaitingJoin) && !!askTier
		})
	);
	// The backend joined the person when an evaluation of this questionnaire was
	// approved. Only the waiting path can say so: a submit that needs no evaluation
	// (`autoAccepted`) creates none, so the backend never joins anyone there.
	$effect(() => {
		if (!awaitingJoin || settled) return;
		const verdict = verdictQuery.data;
		if (!verdict || verdictQuery.dataUpdatedAt < waitingSince) return;
		if (verdict.next_step === 'wait_for_questionnaire_evaluation') return;
		settled = verdict;
	});
	const nowMember = $derived(settled?.next_step === 'already_member');
	const needsProfile = $derived(settled?.next_step === 'complete_profile');
	const poll = createPollWhile(
		() => awaitingJoin && !settled,
		() => void verdictQuery.refetch()
	);

	function checkAgain(): void {
		void verdictQuery.refetch();
		poll.restart();
	}

	// Refresh the server-rendered membership state once, when the join lands.
	let refreshedForMember = false;
	$effect(() => {
		if (!nowMember || refreshedForMember) return;
		refreshedForMember = true;
		void invalidateAll();
	});
	// Only a settled instant verdict turns the link into a Join button. While it
	// loads, or when it fails, the plain "Continue joining" link stays.
	const canJoinHere = $derived(
		joinableHere && !!verdictQuery.data && isInstantJoinVerdict(verdictQuery.data)
	);

	// Never sends a tier-less /apply: the tier is read at call time and only
	// exists when the hint matched a real tier.
	const apply = createApplyMutation(() => ({
		organizationSlug: data.organization.slug,
		tierId: hintedTier?.id ?? null
	}));

	// The event the applicant started from: the returnUrl itself, or the one the
	// membership page carries in its own `?returnUrl=` (the tier-hint path).
	const eventReturnUrl = $derived(
		isEventReturnUrl(returnUrl) ? returnUrl : nestedEventReturnUrl(returnUrl)
	);
	const membershipsHref = resolve('/(auth)/account/memberships', {});

	let outcomeEl = $state<HTMLElement | null>(null);
	// The Join button disappears when the outcome replaces it: park focus on the
	// outcome heading so keyboard and screen reader users do not lose their place.
	$effect(() => {
		if (!apply.showOutcome) return;
		void tick().then(() => {
			const heading = outcomeEl?.querySelector('h2');
			if (!heading) return;
			heading.setAttribute('tabindex', '-1');
			heading.focus();
		});
	});

	let joinEl = $state<HTMLElement | null>(null);
	// The submit form is replaced by the waiting panel, and that panel by the
	// member panel: park focus on the new heading each time.
	$effect(() => {
		if (!awaitingJoin) return;
		void nowMember;
		void settled;
		void tick().then(() => {
			const heading = joinEl?.querySelector('h2');
			if (!heading) return;
			heading.setAttribute('tabindex', '-1');
			heading.focus();
		});
	});

	function goBackToOrg(): void {
		// Cancel is a generic action: with a returnUrl the applicant came via the
		// membership page, so go back there (keeping the returnUrl).
		if (returnUrl) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- built from resolve()
			goto(membershipHref);
		} else {
			goto(resolve('/(public)/org/[slug]', { slug: data.organization.slug }));
		}
	}
</script>

{#snippet backAction()}
	{#if eventReturnUrl}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- sanitized same-origin path -->
		<Button href={eventReturnUrl}>{m['membershipTiers.backToEvent']()}</Button>
	{:else if returnUrl}
		<!-- The membership page the applicant came from, tier anchor and returnUrl kept. -->
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built from resolve() -->
		<Button href={membershipHref}>{m['membershipPlans.viewMembership']()}</Button>
	{:else}
		<Button href={resolve('/(public)/org/[slug]', { slug: data.organization.slug })}>
			{m['membershipQuestionnairePage.backToOrg']({ orgName: data.organization.name })}
		</Button>
	{/if}
{/snippet}

<svelte:head>
	<title>{m['membershipQuestionnairePage.title']()} — {data.organization.name}</title>
</svelte:head>

<!-- Color-block header band — see the event-admission twin of this route for
	 why `bg-secondary` at full strength is the theme-aware poster panel. -->
<div class="bg-background">
	<section class="bg-secondary text-secondary-foreground">
		<div class="container relative mx-auto max-w-3xl px-4 pb-20 pt-8">
			<!-- Sticker-chip rule: the org's own logo, or nothing at all. Pinned
			     top-right, so the PageHeader below carries `md:pr-24` to keep a
			     long title from running under it (the chip is aria-hidden
			     ornament; the title must never be the thing that yields). -->
			<LogoChip
				class="absolute right-4 top-6 hidden md:block"
				logo={data.organization.logo}
				logoThumbnail={data.organization.logo_thumbnail_url}
			/>
			<a
				href={resolve('/(public)/org/[slug]', { slug: data.organization.slug })}
				class="mb-5 inline-flex items-center gap-2 text-sm font-bold underline-offset-4 hover:underline"
			>
				<ArrowLeft class="h-4 w-4" aria-hidden="true" />
				{m['membershipQuestionnairePage.backToOrg']({ orgName: data.organization.name })}
			</a>
			<PageHeader
				volume="poster"
				onBand
				kicker={data.organization.name}
				title={m['membershipQuestionnairePage.title']()}
				subtitle={m['membershipQuestionnairePage.subtitle']({ orgName: data.organization.name })}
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
			<!-- Nothing left to review: the org page's eligibility CTA now advances to apply/join. -->
			<div role="status" bind:this={outcomeEl}>
				{#if apply.showOutcome}
					<EmptyState
						level={2}
						tone="success"
						icon={Check}
						title={apply.outcomeTitle ?? ''}
						body={apply.alreadyMember
							? m['membershipApply.alreadyMemberBody']({ orgName: data.organization.name })
							: apply.awaitingPayment
								? m['membershipApply.awaitingPaymentBody']({ orgName: data.organization.name })
								: apply.completed
									? m['membershipApply.completedBody']({ orgName: data.organization.name })
									: apply.result
										? getApplicationPendingMessage(apply.result.eligibility)
										: undefined}
					>
						{#snippet action()}
							{#if apply.showMemberBadge}
								<p
									class="flex w-full items-center justify-center gap-2 text-sm font-bold text-success"
								>
									<CheckCircle2 class="h-5 w-5" aria-hidden="true" />
									{m['membershipEligibility.memberBadge']()}
								</p>
							{/if}
							{#if apply.awaitingPayment}
								<Button variant="outline" href={membershipsHref}>
									{m['membershipEligibility.seePaymentDetails']()}
								</Button>
							{:else if apply.alreadyMember}
								<Button variant="outline" href={membershipsHref}>
									{m['subscribe.return.checkAccount']()}
								</Button>
							{:else if !apply.completed}
								<Button variant="outline" href={membershipsHref}>
									{m['membershipApply.trackLink']()}
								</Button>
							{/if}
							{#if eventReturnUrl}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- sanitized same-origin path -->
								<Button href={eventReturnUrl}>{m['membershipTiers.backToEvent']()}</Button>
							{:else}
								<Button href={resolve('/(public)/org/[slug]', { slug: data.organization.slug })}>
									{m['membershipQuestionnairePage.backToOrg']({ orgName: data.organization.name })}
								</Button>
							{/if}
						{/snippet}
					</EmptyState>
				{:else}
					<EmptyState
						level={2}
						tone="success"
						icon={Check}
						title={m['membershipQuestionnairePage.acceptedTitle']()}
						body={m['membershipQuestionnairePage.acceptedBody']({
							orgName: data.organization.name
						})}
					>
						{#snippet action()}
							{#if canJoinHere}
								<div class="flex w-full flex-col items-center gap-2">
									<Button
										type="button"
										disabled={apply.isBusy}
										aria-busy={apply.isBusy ? 'true' : undefined}
										onclick={() => apply.apply()}
									>
										{#if apply.isBusy}
											<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
											{m['membershipFlow.joining']()}
										{:else}
											{m['membershipFlow.joinOrgNow']({ orgName: data.organization.name })}
										{/if}
									</Button>
								</div>
							{:else if returnUrl}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built from resolve() -->
								<Button href={membershipHref}>
									{sendsApplication
										? m['membershipFlow.continueToApplication']()
										: m['membershipQuestionnairePage.continueJoining']()}
								</Button>
							{:else}
								<Button href={resolve('/(public)/org/[slug]', { slug: data.organization.slug })}>
									{m['membershipQuestionnairePage.backToOrg']({ orgName: data.organization.name })}
								</Button>
							{/if}
							<!-- Outside the button branch: a refused join refreshes the verdict, which
							     can swap the button for the link, and the reason must stay readable. -->
							{#if apply.profileBlock}
								<MembershipProfileStep
									class="w-full text-left"
									organizationName={data.organization.name}
									missingFields={apply.profileBlock.missing_profile_fields}
									returnPath={membershipHref}
									headingLevel={3}
									autofocus
								/>
							{:else if apply.errorMessage}
								<p role="alert" class="w-full text-sm font-medium text-destructive">
									{apply.errorMessage}
								</p>
							{/if}
						{/snippet}
					</EmptyState>
				{/if}
			</div>
		{:else if awaitingJoin}
			<div role="status" bind:this={joinEl}>
				{#if nowMember}
					<EmptyState
						level={2}
						tone="success"
						icon={Check}
						title={m['membershipQuestionnairePage.nowMemberTitle']({
							orgName: data.organization.name
						})}
						body={m['membershipQuestionnairePage.nowMemberBody']({
							orgName: data.organization.name
						})}
					>
						{#snippet action()}
							{@render backAction()}
						{/snippet}
					</EmptyState>
				{:else if needsProfile && settled}
					<MembershipProfileStep
						organizationName={data.organization.name}
						missingFields={settled.missing_profile_fields}
						returnPath={membershipHref}
						headingLevel={2}
					/>
				{:else if settled}
					<EmptyState
						level={2}
						tone="neutral"
						icon={ClipboardList}
						title={m['membershipQuestionnairePage.reviewDoneTitle']()}
						body={getMembershipStatusMessage(settled)}
					>
						{#snippet action()}
							{@render backAction()}
						{/snippet}
					</EmptyState>
				{:else}
					<EmptyState
						level={2}
						tone="info"
						icon={Clock}
						title={m['membershipQuestionnairePage.pendingJoinsTitle']()}
						body={m['membershipQuestionnairePage.pendingJoinsBody']({
							orgName: data.organization.name
						})}
					>
						{#snippet action()}
							{#if poll.stopped}
								<Button variant="outline" onclick={checkAgain}>
									<RefreshCw class="h-4 w-4" aria-hidden="true" />
									{m['membershipEligibility.checkAgain']()}
								</Button>
							{/if}
							{@render backAction()}
						{/snippet}
					</EmptyState>
				{/if}
			</div>
		{:else}
			<QuestionnaireFillForm
				questionnaire={data.questionnaire}
				submitting={submitMutation.isPending}
				submitted={submitMutation.isSuccess}
				{submitError}
				turnstileSiteKey={data.turnstileSiteKey}
				onSubmit={(payload) => submitMutation.mutate(payload)}
				onCancel={goBackToOrg}
			/>
		{/if}
	</div>
</div>
