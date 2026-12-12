<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { invalidateAll } from '$app/navigation';
	import { mesubscriptionsSubscribe } from '$lib/api/generated/sdk.gen';
	import type { PublicPlanSchema } from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { backendMessage } from '$lib/utils/api-error-detail';
	import { settleSubscriptionCaches } from '$lib/utils/subscription-cache';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import {
		formatPlanPrice,
		isFreePlan,
		isLifetimePlan,
		isSubscriptionActivationPending
	} from '$lib/utils/subscriptions';
	import { formatMoney } from '$lib/utils/format';
	import { formatDate } from '$lib/utils/date';
	import { Loader2 } from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import MembershipProfileStep from './MembershipProfileStep.svelte';
	import {
		isMembershipProfileBlock,
		type MembershipProfileBlock
	} from '$lib/utils/membership-profile';
	import { membershipReturnPath } from '$lib/utils/internal-return-url';

	interface Props {
		open: boolean;
		onOpenChange: (open: boolean) => void;
		/** Narrowed by the caller: only plans with a server-side id are subscribable. */
		plan: PublicPlanSchema & { id: string };
		tierName: string;
		organizationId: string;
		/**
		 * Needed alongside the id because the two caches settled on the free-join
		 * path are slug-keyed, not id-keyed. Without it this dialog could only
		 * invalidate the whole `org`/`organization` prefixes.
		 */
		organizationSlug: string;
		organizationName: string;
		/** Org-level refund policy markdown, shown collapsed when present. */
		refundPolicy?: string | null;
		/**
		 * `Organization.membership_grace_period_days` — how long a failed renewal
		 * keeps access before the membership expires. `0` means no grace at all
		 * (the sweep expires the row on the first pass after the period ends).
		 * Optional because the field carries a server-side default, so the
		 * generated schema types it as optional.
		 */
		gracePeriodDays?: number | null;
		/**
		 * `Organization.membership_subscription_revival_window_days` — how long an
		 * EXPIRED subscription can be restarted in place. `0` means the org
		 * disabled revival entirely, not "zero days to act".
		 */
		revivalWindowDays?: number | null;
	}

	const {
		open,
		onOpenChange,
		plan,
		tierName,
		organizationId,
		organizationSlug,
		organizationName,
		refundPolicy = null,
		gracePeriodDays = null,
		revivalWindowDays = null
	}: Props = $props();

	const accessToken = $derived(authStore.accessToken);
	const queryClient = useQueryClient();

	/**
	 * A FREE plan: nothing is charged, no Stripe session is created, and the
	 * subscription comes back already ACTIVE. Every line of copy below that
	 * quotes a charge, a renewal or Stripe is withdrawn for it — none of them
	 * would be true.
	 */
	const isFree = $derived(isFreePlan(plan));
	/** LIFETIME: never renews, so there is no cadence to promise. */
	const neverExpires = $derived(isLifetimePlan(plan));

	let errorMessage = $state<string | null>(null);
	// The org asks for a complete profile before the join (#1455): not an error,
	// the dialog shows the shared step instead of the alert and the button.
	let profileBlock = $state<MembershipProfileBlock | null>(null);
	const profileReturnPath = $derived(
		membershipReturnPath(
			resolve('/(public)/org/[slug]/membership', { slug: organizationSlug }),
			plan.tier_id
		)
	);
	// Set on success and never cleared: the browser is on its way to Stripe, so
	// the CTA must stay in its loading state until the page is replaced.
	let redirecting = $state(false);

	// The member already paid on an earlier attempt and the activation webhooks
	// are still in flight (409). Not a failure: the dialog swaps its whole body
	// for the "confirming your subscription" wait.
	//
	// Deliberately handled here rather than by closing and deferring to the org
	// page: `CheckoutReturnCard` only mounts when the page was loaded with a
	// Stripe return parameter, so a member who double-submits — or who comes back
	// and subscribes again — would be dropped onto an unchanged page with no
	// explanation of where their money went.
	let activationPending = $state(false);
	/** The backend's translated explanation for that 409, when it sent one. */
	let activationDetail = $state<string | null>(null);

	// The FREE outcome: `checkout_url` was null, so the subscription is already
	// ACTIVE and the membership granted. There is nowhere to redirect to, so the
	// dialog itself has to report the result.
	let joined = $state(false);

	// The OFFLINE outcome: `checkout_url` is null too, but the row is PENDING —
	// the member is held as awaiting payment until staff record it. Reporting it
	// with the free "you're in" copy would claim a membership that does not exist.
	let awaitingPayment = $state(false);
	/** `MySubscriptionSchema.payment_instructions`, only set while awaiting. */
	let paymentInstructions = $state<string | null>(null);
	/** `MySubscriptionSchema.payment_due_by`: when the unpaid request lapses. */
	let paymentDueBy = $state<string | null>(null);
	/** Focus target once the outcome replaces the (now removed) Join button. */
	let offlineHeading = $state<HTMLElement | null>(null);

	// Local predicate on purpose: the /subscribe response has no `plan`, so the
	// prop is the only source for the payment method.
	const isOffline = $derived(plan.payment_method === 'offline');
	const membershipsHref = resolve('/(auth)/account/memberships', {});

	const priceLine = $derived(m['subscribe.priceLine']({ price: formatPlanPrice(plan) }));

	// The bare amount, not the rate: this line is about the charge that happens
	// on confirm, so "€10.00" — never "€10.00 / month".
	const firstChargeAmount = $derived(formatMoney(plan.price, plan.currency));

	const cadence = $derived.by(() => {
		const n = plan.period_count ?? 1;
		if (plan.period_unit === 'year') {
			return n > 1 ? m['subscribe.cadence.years']({ n }) : m['subscribe.cadence.year']();
		}
		return n > 1 ? m['subscribe.cadence.months']({ n }) : m['subscribe.cadence.month']();
	});

	/**
	 * A usable day count, or `null` when the org payload didn't carry the field
	 * (older/slimmer serializations) — never render "undefined days".
	 */
	function dayCount(value: number | null | undefined): number | null {
		return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
	}

	// Grace: `0` is not "a grace period of 0 days" — it means the membership
	// expires on the first sweep after the period ends, so it gets its own copy.
	const gracePeriodLine = $derived.by(() => {
		const days = dayCount(gracePeriodDays);
		if (days === null) return m['subscribe.billing.failedPayment.unknown']();
		if (days === 0) return m['subscribe.billing.failedPayment.none']();
		return days === 1
			? m['subscribe.billing.failedPayment.one']({ days })
			: m['subscribe.billing.failedPayment.other']({ days });
	});

	// Revival: `0` disables revival outright (the backend refuses with "Revival is
	// disabled for this organization"), so promising a window would be a lie.
	const revivalLine = $derived.by(() => {
		const days = dayCount(revivalWindowDays);
		if (days === null) return m['subscribe.billing.expiry.unknown']();
		if (days === 0) return m['subscribe.billing.expiry.none']();
		return days === 1
			? m['subscribe.billing.expiry.one']({ days })
			: m['subscribe.billing.expiry.other']({ days });
	});

	const subscribeMutation = createMutation(() => ({
		mutationFn: async () => {
			errorMessage = null;
			profileBlock = null;
			const res = await mesubscriptionsSubscribe({
				path: { org_id: organizationId },
				body: { plan_id: plan.id },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			// Paid already, webhook still in flight. Keyed on the backend's
			// machine-readable `code` — the sibling `detail` is translated, so
			// matching on it would work only in English.
			if (isSubscriptionActivationPending(res.error)) {
				errorMessage = null;
				activationDetail = backendMessage(res.error);
				activationPending = true;
				return null;
			}
			if (isMembershipProfileBlock(res.error)) {
				profileBlock = res.error;
				// The CTA verdict on the page is stale now.
				queryClient.invalidateQueries({
					queryKey: ['org', organizationSlug, 'join-eligibility']
				});
				return null;
			}
			// hey-api resolves rather than throws — a missing payload is a failure
			// even when no error body came back. The generated type promises
			// `message`, but django-ninja renders `HttpError` as `{ detail }`, so the
			// refusal has to be probed for both shapes: reading `.message` alone
			// would swallow every real reason (plan archived, sold out, org not
			// Stripe-connected, payment processing failed) behind generic copy.
			if (res.error || !res.data) {
				throw new Error(backendMessage(res.error) || m['subscribe.error']());
			}
			// A null `checkout_url` is the FREE answer, not a failure: there is no
			// Stripe object to pay at, `subscription.status` is already `active` and
			// the membership has been granted. Settle the member-facing caches from
			// the response body itself — every surface that cached "not a member"
			// (this org page's inline card, the account hub, the join-eligibility
			// verdict, and the server-rendered `isMember`) is refreshed here, because
			// unlike the Stripe path no return-page mount will do it later.
			if (!res.data.checkout_url) {
				await settleSubscriptionCaches(queryClient, res.data.subscription);
				// The same two slug-keyed caches `CheckoutReturnCard` settles when the
				// Stripe webhook lands — this is the free path's equivalent moment.
				// Admin views of this org.
				queryClient.invalidateQueries({ queryKey: ['organization', organizationSlug] });
				// Every tier's join-eligibility verdict: the key carries the tier as a
				// fourth element, so this three-element prefix reaches all of them.
				queryClient.invalidateQueries({
					queryKey: ['org', organizationSlug, 'join-eligibility']
				});
				const held = isOffline && res.data.subscription.status === 'pending';
				if (held) {
					paymentInstructions = res.data.subscription.payment_instructions ?? null;
					paymentDueBy = res.data.subscription.payment_due_by ?? null;
					awaitingPayment = true;
					// The Join button that held focus is gone; keep focus inside the dialog.
					await tick();
					offlineHeading?.focus();
					// Refresh the server-rendered isMember/membershipStatus. Done after the
					// panel state is set so the outcome stays visible while the page reloads.
					await invalidateAll();
					return null;
				}
				await invalidateAll();
				joined = true;
				return null;
			}
			return { ...res.data, checkout_url: res.data.checkout_url };
		},
		onSuccess: (data) => {
			// `null` is the activation-pending, free-join or offline-hold answer: either way
			// there is no Checkout session to go to, and the body already says so.
			if (!data) return;
			redirecting = true;
			// Hosted Stripe Checkout lives on another origin, so this is a real
			// document navigation, not a SvelteKit one.
			window.location.href = data.checkout_url;
		},
		onError: (err: Error) => {
			errorMessage = err.message || m['subscribe.error']();
		}
	}));

	// Both operands are read unconditionally: a short-circuiting `||` would skip
	// `redirecting` whenever the mutation is still pending, leaving it untracked.
	const isBusy = $derived.by(() => {
		const pending = subscribeMutation.isPending;
		const goingToStripe = redirecting;
		return pending || goingToStripe;
	});

	// A reopened dialog asks again: the user may have completed the profile since.
	$effect(() => {
		if (open) profileBlock = null;
	});

	function handleOpenChange(next: boolean): void {
		// A checkout session is being created; closing now would strand the user
		// mid-redirect.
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
			<DialogTitle>
				{isFree || isOffline
					? m['subscribe.titleFree']({ plan: plan.name })
					: m['subscribe.title']({ plan: plan.name })}
			</DialogTitle>
			<DialogDescription>{tierName}</DialogDescription>
		</DialogHeader>

		{#if activationPending}
			<div class="space-y-2" role="status" aria-live="polite">
				<p class="flex items-center gap-2 text-sm">
					<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
					{m['subscribe.return.confirming']()}
				</p>
				{#if activationDetail}
					<p class="text-sm text-muted-foreground">{activationDetail}</p>
				{/if}
			</div>
		{:else if awaitingPayment}
			<div class="space-y-3">
				<div class="space-y-1" role="status" aria-live="polite">
					<h3 bind:this={offlineHeading} tabindex="-1" class="text-lg font-semibold outline-none">
						{m['subscribe.offline.title']()}
					</h3>
					<p class="text-sm text-muted-foreground">
						{m['subscribe.offline.body']({ orgName: organizationName })}
					</p>
				</div>
				<p class="text-sm font-medium">{formatPlanPrice(plan)}</p>
				<!-- audit-brand-themes COMPOSITED_PAIRS: foreground on muted/0.40 over the dialog
				     surface (background), 14.75 dark / 15.91 light. The intro box below is the same recipe. -->
				{#if paymentInstructions}
					<MarkdownContent
						content={paymentInstructions}
						class="rounded-lg border bg-muted/40 p-3 text-sm"
					/>
				{:else}
					<p class="text-sm text-muted-foreground">
						{m['subscribe.offline.fallback']({ orgName: organizationName })}
					</p>
				{/if}
				{#if paymentDueBy}
					<p class="text-xs text-muted-foreground">
						{m['account.memberships.awaitingDeadline']({ date: formatDate(paymentDueBy) })}
					</p>
				{/if}
				<a
					href={membershipsHref}
					class="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
				>
					{m['membershipEligibility.seePaymentDetails']()}
				</a>
			</div>
		{:else if joined}
			<!-- The free join is already done server-side; this is the only place it
			     can be reported, since there is no Stripe return page to land on. -->
			<div class="space-y-1" role="status" aria-live="polite">
				<h3 class="text-lg font-semibold">{m['subscribe.return.welcome']()}</h3>
				<p class="text-sm text-muted-foreground">{m['subscribe.return.welcomeBody']()}</p>
			</div>
		{:else if profileBlock}
			<MembershipProfileStep
				{organizationName}
				missingFields={profileBlock.missing_profile_fields}
				returnPath={profileReturnPath}
				autofocus
			/>
		{:else}
			<div class="space-y-4">
				<div class="rounded-lg border bg-muted/40 p-3">
					<p class="text-sm text-muted-foreground">{organizationName}</p>
					<p class="text-lg font-semibold">{priceLine}</p>
					<p class="mt-1 text-sm text-muted-foreground">
						{#if isFree}
							{m['subscribe.freeNoCharge']()}
						{:else if isOffline}
							{m['subscribe.offline.intro']({ orgName: organizationName })}
						{:else}
							{m['subscribe.firstCharge']({ price: firstChargeAmount })}
						{/if}
					</p>
				</div>

				<!-- Offline: no auto-renewal is billed, the intro above already says
				     how it is paid. -->
				{#if !isOffline}
					<p class="text-sm text-muted-foreground">
						{#if neverExpires}
							{m['subscribe.neverRenews']()}
						{:else}
							{m['subscribe.autoRenew']({ cadence })}
						{/if}
					</p>
				{/if}

				<!-- The one canonical billing disclosure. Collapsed by default, and
				     deliberately not repeated on any other membership surface.
				     Withdrawn for a FREE plan: all four bullets describe renewals,
				     failed payments and revival windows that can never happen when
				     nothing is ever charged. -->
				{#if !isFree && !isOffline}
					<details class="rounded-lg border p-3">
						<summary
							class="cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
						>
							{m['subscribe.billing.title']()}
						</summary>
						<ul class="ml-4 mt-2 list-disc space-y-1 text-sm text-muted-foreground">
							<li>{m['subscribe.billing.renewal']()}</li>
							<li>{gracePeriodLine}</li>
							<li>{m['subscribe.billing.cancelling']()}</li>
							<li>{revivalLine}</li>
						</ul>
					</details>
				{/if}

				<!-- Nothing was paid, so a refund policy has nothing to speak about. -->
				{#if refundPolicy && !isFree}
					<details class="rounded-lg border p-3">
						<summary
							class="cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
						>
							{m['subscribe.refundPolicy']()}
						</summary>
						<MarkdownContent content={refundPolicy} class="mt-2 text-sm" />
					</details>
				{/if}

				<!-- No Stripe object is involved in a free plan; saying otherwise would
				     imply a payment step that never comes. -->
				{#if !isFree && !isOffline}
					<p class="text-xs text-muted-foreground">{m['subscribe.stripeDisclaimer']()}</p>
				{/if}

				{#if errorMessage}
					<p role="alert" class="text-sm font-medium text-destructive">{errorMessage}</p>
				{/if}
			</div>
		{/if}

		<DialogFooter class="gap-2">
			{#if activationPending || joined || awaitingPayment}
				<!-- Nothing left to press: a second attempt can only hit the same 409
				     until the webhook lands, and a completed free join would only be
				     refused as a duplicate subscription. -->
				<Button variant="outline" onclick={() => handleOpenChange(false)}>
					{m['common.close']()}
				</Button>
			{:else if profileBlock}
				<Button variant="outline" onclick={() => handleOpenChange(false)}>
					{m['common.close']()}
				</Button>
			{:else}
				<Button variant="outline" onclick={() => handleOpenChange(false)} disabled={isBusy}>
					{m['subscribe.cancel']()}
				</Button>
				<Button onclick={() => subscribeMutation.mutate()} disabled={isBusy}>
					{#if isBusy}
						<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
					{/if}
					{#if isFree}
						{m['subscribe.confirmFreeCta']()}
					{:else if isOffline}
						{m['subscribe.offline.confirmCta']()}
					{:else}
						{m['subscribe.confirmCta']()}
					{/if}
				</Button>
			{/if}
		</DialogFooter>
	</DialogContent>
</Dialog>
