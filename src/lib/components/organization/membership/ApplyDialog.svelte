<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { getApplicationPendingMessage } from '$lib/utils/membership-eligibility';
	import { createApplyMutation } from './apply-mutation.svelte';
	import MembershipProfileStep from './MembershipProfileStep.svelte';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { CheckCircle2, Loader2 } from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import {
		safeInternalReturnUrl,
		isEventReturnUrl,
		membershipReturnPath
	} from '$lib/utils/internal-return-url';

	interface Props {
		open: boolean;
		onOpenChange: (open: boolean) => void;
		organizationSlug: string;
		organizationName: string;
		/** `reapply` only changes the framing — the request is identical. */
		mode: 'join' | 'reapply';
		/**
		 * The tier being applied to. Sent to the backend, which resolves that
		 * tier's questionnaire/approval overrides instead of only the org-wide
		 * defaults — without it the application is tier-less and staff have to
		 * guess the tier at approval time (#720).
		 */
		tierId?: string | null;
		/** Names the tier in the dialog heading. */
		tierName?: string | null;
		/**
		 * The plan this application is for, which is what makes it a PAID
		 * application (BE #831: *"A `plan_id` makes this a paid application"*).
		 *
		 * Not an optimization — on a tier that carries an active plan it is the
		 * only application the backend will accept. `TierAvailabilityGate` (#6)
		 * refuses a plan-less `/apply` there with `tier_requires_subscription` and
		 * never reaches the approval gate below it, so without this the dialog can
		 * only ever mint FREE applications and manual-approval gating on a
		 * monetized tier is unreachable through the UI (#735).
		 *
		 * The row carries the plan through to settlement: it advances to APPROVED
		 * when staff decide, and COMPLETED once the subscription bought with this
		 * plan activates.
		 */
		planId?: string | null;
		/** Names the plan in the dialog, so the applicant sees which one they chose. */
		planName?: string | null;
		/**
		 * Join mode only: the join is instant (no review), so the button says
		 * "Join now" and the helper says the person becomes a member right away.
		 * Reapply always keeps the review wording.
		 */
		instantJoin?: boolean;
	}

	const {
		open,
		onOpenChange,
		organizationSlug,
		organizationName,
		mode,
		tierId = null,
		tierName = null,
		planId = null,
		planName = null,
		instantJoin = false
	}: Props = $props();

	let message = $state('');
	const apply = createApplyMutation(() => ({ organizationSlug, tierId, planId }));

	// Unique per instance: the dialog can sit next to other labelled controls.
	const uid = $props.id();
	const messageId = `${uid}-message`;
	const counterId = `${uid}-counter`;
	// Offered (never auto-followed: this is a dialog) when the applicant came from an event.
	const eventReturnUrl = $derived.by(() => {
		const url = safeInternalReturnUrl();
		return isEventReturnUrl(url) ? url : null;
	});
	const membershipsHref = resolve('/(auth)/account/memberships', {});

	const profileBlock = $derived(apply.profileBlock);
	const profileReturnPath = $derived(
		membershipReturnPath(
			resolve('/(public)/org/[slug]/membership', { slug: organizationSlug }),
			tierId ?? undefined
		)
	);

	const instant = $derived(instantJoin && mode === 'join');

	const isBusy = $derived(apply.isBusy);
	const result = $derived(apply.result);
	const alreadyMember = $derived(apply.alreadyMember);
	const completed = $derived(apply.completed);
	const awaitingPayment = $derived(apply.awaitingPayment);
	const showOutcome = $derived(apply.showOutcome);
	const showMemberBadge = $derived(apply.showMemberBadge);
	const errorMessage = $derived(apply.errorMessage);

	const heading = $derived.by(() => {
		if (apply.outcomeTitle) return apply.outcomeTitle;
		if (tierName) {
			// The tier is the thing being joined, so it — not the org — names the
			// dialog. The org still appears in the description line below.
			return mode === 'reapply'
				? m['membershipApply.reapplyTitleTier']({ tier: tierName })
				: m['membershipApply.titleTier']({ tier: tierName });
		}
		return mode === 'reapply'
			? m['membershipApply.reapplyTitle']({ orgName: organizationName })
			: m['membershipApply.title']({ orgName: organizationName });
	});

	// The submit button that held focus disappears when an outcome replaces the
	// form, which would drop focus out of the dialog: park it on the new heading.
	let titleEl = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!showOutcome && !profileBlock) return;
		void tick().then(() => titleEl?.focus());
	});

	// A reopened dialog must start from a blank form — reset on open, so the
	// outgoing content stays intact during the close animation.
	$effect(() => {
		if (!open) return;
		message = '';
		apply.reset();
	});

	function handleOpenChange(next: boolean): void {
		// The application is in flight; closing now would hide the outcome.
		if (!next && isBusy) return;
		onOpenChange(next);
	}
</script>

<Dialog {open} onOpenChange={handleOpenChange}>
	<DialogContent
		class="max-h-[90vh] overflow-y-auto sm:max-w-md"
		escapeKeydownBehavior={isBusy ? 'ignore' : 'close'}
		interactOutsideBehavior={isBusy ? 'ignore' : 'close'}
		showCloseButton={!isBusy}
	>
		<DialogHeader>
			<DialogTitle bind:ref={titleEl} tabindex={-1} class="outline-none">{heading}</DialogTitle>
			<DialogDescription>
				{#if alreadyMember}
					{m['membershipApply.alreadyMemberBody']({ orgName: organizationName })}
				{:else if awaitingPayment}
					{m['membershipApply.awaitingPaymentBody']({ orgName: organizationName })}
				{:else if result}
					{completed
						? m['membershipApply.completedBody']({ orgName: organizationName })
						: m['membershipApply.pendingBody']()}
				{:else if planName}
					<!-- Which plan the application will carry. The applicant pressed Apply
					     on one specific card and the row's `plan` FK is set from it, so the
					     dialog says so rather than leaving them to infer it from whichever
					     button they happened to press. -->
					{m['membershipApply.forPlan']({ orgName: organizationName, plan: planName })}
				{:else}
					{organizationName}
				{/if}
			</DialogDescription>
		</DialogHeader>

		{#if showOutcome}
			<div class="space-y-3">
				{#if showMemberBadge}
					<p class="flex items-center gap-2 text-sm font-bold text-success">
						<CheckCircle2 class="h-5 w-5" aria-hidden="true" />
						{m['membershipEligibility.memberBadge']()}
					</p>
					{#if alreadyMember}
						<!-- The hub spells out the member's state. -->
						<a
							href={membershipsHref}
							class="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
						>
							{m['subscribe.return.checkAccount']()}
						</a>
					{/if}
				{:else if awaitingPayment}
					<a
						href={membershipsHref}
						class="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
					>
						{m['membershipEligibility.seePaymentDetails']()}
					</a>
				{:else if result}
					<p class="text-sm text-muted-foreground">
						{getApplicationPendingMessage(result.eligibility)}
					</p>
					<a
						href={membershipsHref}
						class="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
					>
						{m['membershipApply.trackLink']()}
					</a>
				{/if}
			</div>

			<DialogFooter>
				{#if eventReturnUrl}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- sanitized same-origin path -->
					<Button href={eventReturnUrl}>{m['membershipTiers.backToEvent']()}</Button>
				{/if}
				<!-- The outcome is final, so this dismisses rather than cancels. -->
				<Button variant="outline" onclick={() => handleOpenChange(false)}>
					{m['dialogContent.close']()}
				</Button>
			</DialogFooter>
		{:else if profileBlock}
			<MembershipProfileStep
				{organizationName}
				missingFields={profileBlock.missing_profile_fields}
				returnPath={profileReturnPath}
			/>

			<DialogFooter>
				<Button variant="outline" onclick={() => handleOpenChange(false)}>
					{m['dialogContent.close']()}
				</Button>
			</DialogFooter>
		{:else}
			<form
				class="space-y-4"
				onsubmit={(e) => {
					e.preventDefault();
					apply.apply(message);
				}}
			>
				<div>
					<label for={messageId} class="block text-sm font-medium">
						{m['membershipApply.messageOptional']()}
					</label>
					<textarea
						id={messageId}
						bind:value={message}
						placeholder={m['membershipApply.messagePlaceholder']()}
						rows="4"
						maxlength="500"
						aria-describedby={counterId}
						disabled={isBusy}
						class="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:opacity-50"
					></textarea>
					<p id={counterId} class="mt-1 text-xs text-muted-foreground">
						{m['membershipApply.characters']({ count: message.length })}
					</p>
				</div>

				<p class="text-sm text-muted-foreground">
					{instant ? m['membershipFlow.instantHelper']() : m['membershipFlow.reviewHelper']()}
				</p>

				{#if errorMessage}
					<p role="alert" class="text-sm font-medium text-destructive">{errorMessage}</p>
				{/if}

				<DialogFooter class="gap-2">
					<Button
						type="button"
						variant="outline"
						onclick={() => handleOpenChange(false)}
						disabled={isBusy}
					>
						{m['membershipApply.cancel']()}
					</Button>
					<Button type="submit" disabled={isBusy}>
						{#if isBusy}
							<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
							{instant ? m['membershipFlow.joining']() : m['membershipApply.submitting']()}
						{:else}
							{instant ? m['membershipFlow.joinNow']() : m['membershipApply.submit']()}
						{/if}
					</Button>
				</DialogFooter>
			</form>
		{/if}
	</DialogContent>
</Dialog>
