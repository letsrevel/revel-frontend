<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { onDestroy } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { createQuery } from '@tanstack/svelte-query';
	import type { MembershipStatus, MembershipTierSchema } from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { joinEligibilityQueryOptions } from '$lib/queries/join-eligibility';
	import {
		getMembershipCtaKind,
		isNoteOnlyMembershipCta,
		getMembershipStatusMessage
	} from '$lib/utils/membership-eligibility';
	import RetryCountdown from '$lib/components/events/RetryCountdown.svelte';
	import { isInstantJoinVerdict } from '$lib/utils/membership-flow';
	import { createPollWhile } from '$lib/utils/poll-while.svelte';
	import ApplyDialog from './ApplyDialog.svelte';
	import MembershipProfileStep from './MembershipProfileStep.svelte';
	import { Button } from '$lib/components/ui/button';
	import {
		Award,
		Check,
		ClipboardList,
		Clock,
		CreditCard,
		Crown,
		RefreshCw,
		Shield,
		UserPlus
	} from '@lucide/svelte';
	import { cn } from '$lib/utils/cn';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import type { Tone } from '$lib/components/common/tones';
	import { resolve } from '$app/paths';
	import { loginHref as buildLoginHref, withReturnUrl } from '$lib/utils/safe-redirect';
	import { membershipReturnPath, safeInternalReturnUrl } from '$lib/utils/internal-return-url';

	interface Props {
		organizationSlug: string;
		organizationName: string;
		isAuthenticated: boolean;
		/** From the server-rendered page; the eligibility verdict can also say so. */
		isMember?: boolean;
		membershipTier?: MembershipTierSchema | null;
		membershipStatus?: MembershipStatus | null;
		isOwner?: boolean;
		isStaff?: boolean;
		class?: string;
		/**
		 * The tier this CTA asks about.
		 *
		 * Present → *tier mode*: the verdict is resolved against that tier (its own
		 * questionnaire/approval overrides, not just the org defaults) and joining
		 * posts the tier, so the application is no longer tier-less.
		 *
		 * Absent → *summary mode*, for surfaces that stand outside the tier grid
		 * (the org landing hero). There every actionable verdict becomes a link to
		 * `/org/[slug]/membership`, because there is no honest way to apply without
		 * first choosing a tier — that is exactly the hole #720 exists to close.
		 */
		tierId?: string | null;
		/** Names the tier in the CTA, so N cards do not all read "Join". */
		tierName?: string | null;
		/**
		 * A representative plan of this tier, which changes what the backend is
		 * ASKED — and on a monetized tier it is the only way to get an answer worth
		 * rendering (#735).
		 *
		 * Without it, gate #6 (`TierAvailabilityGate`) short-circuits any tier
		 * carrying an active plan with `tier_requires_subscription` and no
		 * `next_step`, so the CTA rendered the org's policy prose and offered
		 * nothing — the approval gate below it never even ran. With it the verdict
		 * names a move (`submit_application`, `submit_questionnaire`,
		 * `wait_for_approval`, `proceed_to_payment`, …).
		 *
		 * `TierCard` supplies it, and only for a GATED tier, so an ungated paid
		 * tier's CTA is untouched. It is the same plan the tier's plan cards are
		 * gated on, and the query options are shared — so this is the SAME cache
		 * key and one request, not a second round trip per tier.
		 */
		planId?: string | null;
		/**
		 * Tier mode only: this tier's plans are on screen next to the CTA, so a
		 * `proceed_to_payment` verdict points at them instead of linking away.
		 */
		plansInline?: boolean;
		/**
		 * Reports whether this CTA's application dialog is open. A parent that may
		 * replace the CTA (TierCard swaps it for a note once the viewer joins) must
		 * keep it mounted while this is true, or the dialog is destroyed mid-read.
		 */
		onDialogOpenChange?: (open: boolean) => void;
	}

	const {
		organizationSlug,
		organizationName,
		isAuthenticated,
		isMember = false,
		membershipTier = null,
		membershipStatus = null,
		isOwner = false,
		isStaff = false,
		class: className,
		tierId = null,
		tierName = null,
		planId = null,
		plansInline = false,
		onDialogOpenChange
	}: Props = $props();

	const uid = $props.id();
	const isTierMode = $derived(!!tierId);

	/**
	 * The verdict was asked WITH a plan and that tier's plan cards are on screen,
	 * so every step it names that is per-plan — apply, re-apply, pay — belongs to
	 * those cards, which carry the plan's id and its name. This CTA points at them
	 * instead of offering a second, plan-less copy of the same button (#735).
	 *
	 * Gated on `planId` rather than on `plansInline` alone: a tier whose plans are
	 * all offline still renders plan cards but gets no plan-bearing verdict, and
	 * its CTA must keep behaving exactly as it did.
	 */
	const deferToPlans = $derived.by(() => {
		// Both operands read unconditionally: `&&` inside a `$derived` would leave
		// the skipped one untracked.
		const plan = !!planId;
		const inline = plansInline;
		return plan && inline;
	});

	// Status badge styling on the semantic tone tokens rather than a hand-picked
	// green/yellow/grey/red ramp — each pill still carries its own translated
	// label (`memberStatus.*`), so the fill never says it alone. These are the
	// same four pairs the pills used to spell out as class strings, now handed to
	// `common/StatusBadge` as tones (#795): success/highlight/muted/destructive
	// are exactly what tones success/warning/neutral/danger render.
	const statusTones: Record<MembershipStatus, Tone> = {
		active: 'success',
		paused: 'warning',
		cancelled: 'neutral',
		banned: 'danger',
		awaiting_payment: 'warning'
	};

	/**
	 * Member standing wins over staff when both are true (the tier cards apply
	 * member rules to staff who are members); the owner wins over everything and
	 * is handled by the first branch. Callers pass `isStaff` unmasked.
	 */
	const showStaffBadge = $derived.by(() => {
		const staff = isStaff;
		const member = isMember;
		const tierMode = isTierMode;
		// Tier mode is a join surface: staff who are not members join like anyone
		// else. The badge stays only as a standing display in summary mode.
		return staff && !member && !tierMode;
	});

	const accessToken = $derived(authStore.accessToken);

	// Every operand is read unconditionally: `&&`/`||` inside a `$derived` would
	// short-circuit, leaving the skipped signal untracked by the query options.
	const hasServerVerdict = $derived.by(() => {
		const owner = isOwner;
		const staff = isStaff;
		const member = isMember;
		const tierMode = isTierMode;
		return owner || (staff && !tierMode) || member;
	});

	// The badge branches answer the question on their own — asking the backend
	// would be a wasted round trip on every org page an owner visits.
	const queryEnabled = $derived.by(() => {
		const authed = isAuthenticated;
		const settled = hasServerVerdict;
		const token = !!accessToken;
		return authed && !settled && token;
	});

	// The tier is part of the key, not just the request: verdicts are per tier
	// (one may be joinable while its neighbour wants a questionnaire) and a
	// shared key would serve whichever card asked first to all of them. The
	// existing `['org', slug, 'join-eligibility']` invalidations still reach
	// every entry — TanStack matches keys by prefix.
	const eligibilityQuery = createQuery(() =>
		joinEligibilityQueryOptions({
			organizationSlug,
			tierId,
			planId,
			accessToken,
			enabled: queryEnabled
		})
	);

	const eligibility = $derived(eligibilityQuery.data ?? null);
	const ctaKind = $derived(eligibility ? getMembershipCtaKind(eligibility) : null);
	const instant = $derived(isInstantJoinVerdict(eligibility));
	const noteOnly = $derived(
		eligibility ? isNoteOnlyMembershipCta(eligibility, deferToPlans) : false
	);

	// `isPending`, not `isLoading` — same distinction as
	// `routes/(auth)/account/memberships/+page.svelte`: a query that is still
	// *disabled* reports `isLoading === false`, and `queryEnabled` stays false for
	// the whole SSR + client-auth-bootstrap window (`accessToken` is null there).
	// Gating the placeholder on `isLoading` would therefore leave the CTA slot
	// empty in the server HTML and through hydration — exactly the hole this
	// branch exists to fill — and only start it once the request was already in
	// flight. `isPending` covers disabled-and-never-fetched too, so the skeleton
	// is on screen from first paint until the verdict lands.
	//
	// The trade-off is the mirror of that file's: a user the server says is
	// authenticated whose token never arrives keeps the skeleton forever. Here
	// `isAuthenticated` comes from the server-rendered page data (guests are
	// caught by the branch above and never reach this one), so the only way to
	// sit here is a bootstrap that genuinely has not finished yet.
	const isVerdictPending = $derived(eligibilityQuery.isPending);

	// A cached failure must not outlive the question. If the props flip to
	// member/staff/owner (an accepted application calls `invalidateAll()`), the
	// chain switches to a badge and the stale error line would contradict it.
	const showLoadError = $derived.by(() => {
		const failed = eligibilityQuery.isError;
		const authed = isAuthenticated;
		const settled = hasServerVerdict;
		return failed && authed && !settled;
	});

	/** The tier grid: where a membership is actually chosen. */
	const membershipHref = $derived(
		resolve('/(public)/org/[slug]/membership', { slug: organizationSlug })
	);

	// Tier mode only, and it comes back to the grid rather than the org landing
	// page: the login round trip exists so the visitor can press Join on a tier,
	// so it must return them to where that button is.
	// The membership page's own `?returnUrl=` (e.g. the members-only event the
	// visitor came from) rides inside the login return target, so it survives login.
	const loginHref = $derived(
		buildLoginHref(withReturnUrl(membershipHref, safeInternalReturnUrl()))
	);

	/** The label a join button carries: the tier when there is one, else the org. */
	const joinLabel = $derived(
		tierName
			? m['membershipEligibility.joinTier']({ tier: tierName })
			: m['membershipEligibility.join']({ orgName: organizationName })
	);

	/** The application flavour of `joinLabel`: names the tier, so N cards stay apart. */
	const applyLabel = $derived(
		tierName
			? m['membershipFlow.applyToJoinTier']({ tier: tierName })
			: m['membershipPlans.applyCta']()
	);

	const membershipsHref = resolve('/(auth)/account/memberships', {});

	const questionnaireHref = $derived.by(() => {
		const id = eligibility?.questionnaire_id;
		if (!id) return null;
		return withReturnUrl(
			resolve('/(public)/org/[slug]/questionnaire/[id]', { slug: organizationSlug, id }),
			membershipReturnPath(membershipHref, tierId ?? undefined)
		);
	});

	/** Where the profile page sends the user back to once the profile is complete. */
	const profileReturnPath = $derived(
		isTierMode ? membershipReturnPath(membershipHref, tierId ?? undefined) : membershipHref
	);

	// #1450: while "questionnaire under review" is on screen, ask again every 10 s
	// so an approval shows without a reload. Scoped to this CTA (cleared when the
	// state leaves the screen), paused in a hidden tab, and capped at 5 minutes;
	// after that a "Check again" button takes over. The button stays mounted
	// (`stopped`) while polling restarts, so the focus the user put on it is kept.
	const waitingForEvaluation = $derived(
		ctaKind === 'waiting' && eligibility?.next_step === 'wait_for_questionnaire_evaluation'
	);
	const poll = createPollWhile(
		() => waitingForEvaluation,
		() => void eligibilityQuery.refetch()
	);

	function checkAgain(): void {
		void eligibilityQuery.refetch();
		poll.restart();
	}

	// A verdict that turns `already_member` after this CTA showed a non-member one
	// (an approved questionnaire joined the user, BE #1834): refresh the
	// server-rendered membership state once. A first verdict that is already
	// member is not proof of a stale page: `TierCard` asks for every tier, also
	// for users who are members of another tier, and the server may count a
	// membership state (e.g. paused) differently from the join gate. Both records are
	// keyed by organization and tier: the org page reuses this component across
	// organizations, and the guard must not carry over to the next one.
	// Plain records, not reactive: the effect reads and writes them, and a
	// reactive write would re-run it.
	const sawNonMember: Record<string, true> = {};
	const refreshed: Record<string, true> = {};
	$effect(() => {
		const key = `${organizationSlug}:${tierId ?? ''}`;
		const kind = ctaKind;
		if (!kind) return;
		if (kind !== 'member') {
			sawNonMember[key] = true;
			return;
		}
		if (!sawNonMember[key] || refreshed[key]) return;
		refreshed[key] = true;
		void invalidateAll();
	});

	let applyOpen = $state(false);
	let applyMode = $state<'join' | 'reapply'>('join');
	// Captured on open: a verdict refetch while the dialog is open must not flip its labels.
	let applyInstant = $state(false);
	const helperId = $derived(`${uid}-flow-helper`);

	function setApplyOpen(next: boolean): void {
		applyOpen = next;
		onDialogOpenChange?.(next);
	}

	// Destroyed with the dialog open (e.g. the viewer became staff): tell the
	// parent, so its "keep the CTA mounted" flag does not outlive the dialog.
	onDestroy(() => {
		if (applyOpen) onDialogOpenChange?.(false);
	});

	function openApply(mode: 'join' | 'reapply'): void {
		applyMode = mode;
		applyInstant = instant && mode === 'join';
		setApplyOpen(true);
	}
</script>

{#snippet memberBadge()}
	<!-- Ported from the legacy RequestMembershipButton: status pill + tier pill,
	     each labelled by its own text so nothing is conveyed by colour alone.
	     Hand-rolled spans until #795 — they carried `aria-label` on a role-less
	     <span>, the exact pattern that issue rules against, and their class
	     strings were `common/StatusBadge`'s tone map spelled out by hand. Now they
	     ARE StatusBadges: the tone map replaces `statusStyles`, `srLabel` turns
	     each name into real sr-only content, and `class` pins the slightly roomier
	     legacy geometry (gap-1.5 px-3 py-1.5) so nothing moves on screen. -->
	<div class={cn('inline-flex flex-wrap items-center gap-2', className)} role="status">
		{#if membershipStatus}
			<StatusBadge
				tone={statusTones[membershipStatus]}
				label={m[`memberStatus.${membershipStatus}`]()}
				icon={Check}
				class="gap-1.5 px-3 py-1.5"
				srLabel={m['membershipEligibility.memberStatusAriaLabel']({
					status: m[`memberStatus.${membershipStatus}`]()
				})}
			/>
		{/if}

		{#if membershipTier}
			<StatusBadge
				tone="info"
				label={membershipTier.name}
				icon={Award}
				class="gap-1.5 px-3 py-1.5"
				srLabel={m['membershipEligibility.memberTierAriaLabel']({ tier: membershipTier.name })}
			/>
		{:else if !membershipStatus}
			<!-- Eligibility-derived membership: no server props to describe it. -->
			<StatusBadge
				tone="success"
				label={m['membershipEligibility.memberBadge']()}
				icon={Check}
				class="gap-1.5 px-3 py-1.5"
				srLabel={m['membershipEligibility.memberBadgeAriaLabel']()}
			/>
		{/if}
	</div>
{/snippet}

{#if isOwner}
	<div
		class={cn(
			'inline-flex items-center gap-2 rounded-md border border-primary bg-primary/10 px-4 py-2 text-sm font-bold text-primary',
			className
		)}
		role="status"
		aria-label={m['membershipEligibility.ownerBadgeAriaLabel']()}
	>
		<Crown class="h-4 w-4" aria-hidden="true" />
		{m['membershipEligibility.ownerBadge']()}
	</div>
{:else if showStaffBadge}
	<div
		class={cn(
			'inline-flex items-center gap-2 rounded-md border border-info/40 bg-info/10 px-4 py-2 text-sm font-bold text-foreground',
			className
		)}
		role="status"
		aria-label={m['membershipEligibility.staffBadgeAriaLabel']()}
	>
		<Shield class="h-4 w-4" aria-hidden="true" />
		{m['membershipEligibility.staffBadge']()}
	</div>
{:else if isMember}
	{@render memberBadge()}
{:else if !isAuthenticated}
	<!-- A real link, not a scripted redirect: it survives no-JS, middle-click and
	     the browser's own "open in new tab". SvelteKit routes it client-side.
	     Summary mode sends the visitor to the tier grid rather than straight to
	     login: the grid is public, so they get to see what they would be joining
	     before being asked for an account. -->
	<Button href={isTierMode ? loginHref : membershipHref} class={className}>
		<UserPlus class="h-4 w-4" aria-hidden="true" />
		{joinLabel}
	</Button>
{:else if eligibility && ctaKind}
	<div class={cn('flex flex-col items-start gap-2', className)}>
		{#if deferToPlans && (ctaKind === 'join' || ctaKind === 'apply' || ctaKind === 'reapply')}
			<!-- #735. Every step here is per-PLAN — an application on a monetized
			     tier has to name one or the backend refuses it — so the affordance
			     lives on the plan cards, which know the id and the name, and this
			     says where to look and what happens next. `role="note"`, the same
			     shape the `payment` branch already uses for the same reason.
			     `join` is the allowed-but-plan-less shape, which the payment gate
			     makes unreachable for a plan-bearing question; it keeps the eligible
			     wording rather than the under-review one. -->
			<p role="note" class="text-sm text-muted-foreground">
				{ctaKind === 'join'
					? m['membershipEligibility.choosePlan']()
					: m['membershipEligibility.applyChoosePlan']()}
			</p>
		{:else if ctaKind === 'apply'}
			<!-- No plan on this CTA, so it cannot mint the paid application the
			     verdict is asking for: send them to the grid, where the plan cards
			     can. Unreachable in practice — `submit_application` is emitted by
			     the payment gate, which only runs for a plan-bearing question. -->
			<Button href={membershipHref}>
				<UserPlus class="h-4 w-4" aria-hidden="true" />
				{m['membershipPlans.viewMembership']()}
			</Button>
		{:else if ctaKind === 'join'}
			{#if isTierMode}
				<Button onclick={() => openApply('join')} aria-describedby={helperId}>
					<UserPlus class="h-4 w-4" aria-hidden="true" />
					{instant ? joinLabel : applyLabel}
				</Button>
				<p id={helperId} class="text-sm text-muted-foreground">
					{instant ? m['membershipFlow.instantHelper']() : m['membershipFlow.reviewHelper']()}
				</p>
			{:else}
				<!-- Summary mode: applying from here would create the tier-less
				     application #720 is about, so it offers the grid instead. -->
				<Button href={membershipHref}>
					<UserPlus class="h-4 w-4" aria-hidden="true" />
					{m['membershipPlans.viewMembership']()}
				</Button>
			{/if}
		{:else if ctaKind === 'reapply'}
			{#if isTierMode}
				<Button onclick={() => openApply('reapply')}>
					<UserPlus class="h-4 w-4" aria-hidden="true" />
					{m['membershipEligibility.reapply']()}
				</Button>
			{:else}
				<Button href={membershipHref}>
					<UserPlus class="h-4 w-4" aria-hidden="true" />
					{m['membershipEligibility.reapply']()}
				</Button>
			{/if}
		{:else if ctaKind === 'payment'}
			<!-- Every gate is cleared and only the charge is left. With the tier's
			     plans on screen the CTA is one of those cards, so this says so in
			     words; anywhere else it links to where they live. -->
			{#if plansInline}
				<p role="note" class="text-sm text-muted-foreground">
					{m['membershipEligibility.choosePlan']()}
				</p>
			{:else}
				<Button href={membershipHref}>
					<CreditCard class="h-4 w-4" aria-hidden="true" />
					{m['membershipPlans.viewMembership']()}
				</Button>
			{/if}
		{:else if ctaKind === 'questionnaire' && questionnaireHref}
			<!-- Button-styled, but left as a link: `role="button"` would demand a
			     Space-key handler the anchor does not have. -->
			<Button href={questionnaireHref}>
				<ClipboardList class="h-4 w-4" aria-hidden="true" />
				{m['membershipEligibility.questionnaireCta']()}
			</Button>
		{:else if ctaKind === 'waiting'}
			<Button variant="secondary" disabled>
				<Clock class="h-4 w-4" aria-hidden="true" />
				{#if eligibility?.next_step === 'wait_for_questionnaire_evaluation'}
					{m['membershipEligibility.questionnaireUnderReview']()}
				{:else if eligibility?.next_step === 'wait_for_offline_payment'}
					{m['memberStatus.awaiting_payment']()}
				{:else}
					{m['membershipEligibility.waiting']()}
				{/if}
			</Button>
			<!-- A questionnaire under review is not an application yet, so the hub's
			     Applications list would be empty: no tracking link for that state. -->
			{#if eligibility?.next_step === 'wait_for_offline_payment'}
				<a
					href={membershipsHref}
					class="rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
				>
					{m['membershipEligibility.seePaymentDetails']()}
				</a>
			{:else if eligibility?.next_step !== 'wait_for_questionnaire_evaluation'}
				<a
					href={membershipsHref}
					class="text-sm font-medium text-primary underline-offset-4 hover:underline"
				>
					{m['membershipEligibility.trackApplication']()}
				</a>
			{/if}
			{#if waitingForEvaluation && poll.stopped}
				<Button variant="outline" size="sm" onclick={checkAgain}>
					<RefreshCw class="h-4 w-4" aria-hidden="true" />
					{m['membershipEligibility.checkAgain']()}
				</Button>
			{/if}
		{:else if ctaKind === 'retry_later'}
			<Button variant="secondary" disabled>
				{m['membershipEligibility.questionnaireCta']()}
			</Button>
			{#if eligibility.retry_on}
				<RetryCountdown retryOn={eligibility.retry_on} class="text-muted-foreground" />
			{/if}
		{:else if ctaKind === 'member'}
			{@render memberBadge()}
		{:else if ctaKind === 'profile'}
			<MembershipProfileStep
				{organizationName}
				missingFields={eligibility.missing_profile_fields}
				returnPath={profileReturnPath}
			/>
		{:else if noteOnly}
			<!-- `info`, plus the questionnaire verdict with no questionnaire to
			     point at: nothing to do here, so say why. Picked by the SAME helper
			     `TierCard` uses to leave this CTA out (#1159), so the two cannot
			     drift. -->
			<p role="note" class="text-sm text-muted-foreground">
				{getMembershipStatusMessage(eligibility)}
			</p>
		{/if}
	</div>
{:else if isVerdictPending}
	<!-- Purely decorative: sized like the default Button (h-10) so the verdict
	     lands without shifting the header, and `aria-hidden` so screen readers are
	     not told about a box with no content. The failure and success states both
	     announce themselves, so nothing is lost by staying silent here. -->
	<div
		class={cn('h-10 w-40 max-w-full animate-pulse rounded-md bg-muted', className)}
		aria-hidden="true"
	></div>
{/if}

<!--
	Pre-mounted polite live region (WCAG 2.1 AA §4.1.3), same house pattern as
	ChangePlanDialog: the failure replaces the placeholder without moving focus,
	so it would otherwise never be announced — and a live region injected together
	with its first message is not observed by assistive tech and stays silent. The
	wrapper therefore lives outside the chain and is `empty:hidden` until it has
	something to say.

	`retry: false` on the query is deliberate (a rejected verdict is a decision,
	not a blip, and silent retries would hammer the endpoint on every org page),
	so this button is the whole recovery path — without it the join CTA never
	comes back short of a full page reload.
-->
<div aria-live="polite" class="empty:hidden">
	{#if showLoadError}
		<div class={cn('flex flex-col items-start gap-2', className)}>
			<p class="text-sm font-medium text-destructive">
				{m['membershipEligibility.loadError']()}
			</p>
			<!-- Not disabled while the retry is in flight: unlike ChangePlanDialog's
			     footer this button is not inside a focus trap, so disabling the very
			     control the user just activated would drop focus to <body> (WCAG 2.4.3).
			     The spinning icon carries the busy state instead, and TanStack collapses
			     an impatient double-click into one in-flight request. -->
			<Button variant="outline" size="sm" onclick={() => void eligibilityQuery.refetch()}>
				<RefreshCw
					class={cn('h-4 w-4', eligibilityQuery.isFetching && 'animate-spin')}
					aria-hidden="true"
				/>
				{m['membershipEligibility.retryLoad']()}
			</Button>
		</div>
	{/if}
</div>

<!--
	Deliberately outside the whole chain above, not just the ctaKind branches: a
	completed application calls `invalidateAll()`, the reloaded page reports
	`isMember`, and the chain switches to the member badge. Rendered inside, the
	dialog would be destroyed mid-read — an unannounced context change that drops
	focus to <body> (WCAG 3.2). Here the badge simply appears behind it, and the
	dialog lives until the user closes it. Its own `open` state is the only gate;
	nothing outside the CTA branches can set it.

	Summary mode never opens it — there is no tier to apply to from there — so it
	is not mounted at all, rather than mounted and unreachable.
-->
{#if isTierMode}
	<ApplyDialog
		open={applyOpen}
		onOpenChange={setApplyOpen}
		{organizationSlug}
		{organizationName}
		{tierId}
		{tierName}
		{planId}
		mode={applyMode}
		instantJoin={applyInstant}
	/>
{/if}
