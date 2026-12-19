<script lang="ts">
	import type { EventUserEligibility, EventTokenPreviewSchema } from '$lib/api/generated/types.gen';
	import { cn } from '$lib/utils/cn';
	import {
		AlertCircle,
		ClipboardList,
		Clock,
		Mail,
		UserPlus,
		Users,
		Ticket,
		Bell,
		XCircle,
		Calendar,
		UserCircle
	} from '@lucide/svelte';
	import { getMissingProfileFieldLabel, getReasonCodeMessage } from '$lib/utils/eligibility';
	import { formatDateTime, formatDateLongMonth } from '$lib/utils/date';
	import IneligibilityActionButton from './IneligibilityActionButton.svelte';
	import RetryCountdown from './RetryCountdown.svelte';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		eligibility: EventUserEligibility;
		eventId: string;
		eventSlug: string;
		organizationSlug: string;
		organizationName: string;
		eventTokenDetails?: EventTokenPreviewSchema | null;
		applyBefore?: string | null;
		/** Refresh eligibility after a successful invitation/whitelist request. */
		onInvitationRequestSuccess?: () => void;
		onWhitelistRequestSuccess?: () => void;
		/** Opens the ticket-tier modal; required for the purchase_ticket / choose_another_tier steps. */
		onGetTicketsClick?: () => void;
		class?: string;
	}

	const {
		eligibility,
		eventId,
		eventSlug,
		organizationSlug,
		organizationName,
		eventTokenDetails,
		applyBefore,
		onInvitationRequestSuccess,
		onWhitelistRequestSuccess,
		onGetTicketsClick,
		class: className
	}: Props = $props();

	// Prefer the stable backend `reason_code` enum; fall back to literal prose
	// while older code paths or pre-deploy backends still ship reason as a string.
	const SPOTS_RESERVED_REASON = 'Spots are currently reserved for waitlist members.';
	const WAITING_FOR_BATCH_REASON = 'You are on the waitlist. Waiting for your turn.';

	const isSpotsReserved = $derived(
		eligibility.reason_code === 'spots_reserved_for_waitlist' ||
			eligibility.reason === SPOTS_RESERVED_REASON
	);
	const isWaitingForBatch = $derived(
		eligibility.reason_code === 'on_waitlist_waiting_for_batch' ||
			eligibility.reason === WAITING_FOR_BATCH_REASON
	);

	// The ticket-modal steps are inert without a handler: render no action rather than a dead button.
	const needsTicketsHandler = $derived(
		eligibility.next_step === 'purchase_ticket' || eligibility.next_step === 'choose_another_tier'
	);
	const hasActionButton = $derived(
		(!!eligibility.next_step && (!needsTicketsHandler || !!onGetTicketsClick)) ||
			!!eventTokenDetails?.grants_invitation
	);

	/**
	 * Format an ISO datetime to the user's locale (absolute time)
	 */
	function formatTime(iso: string): string {
		const date = new Date(iso);
		if (isNaN(date.getTime())) return iso;
		return formatDateTime(iso);
	}

	/**
	 * Format the apply_before deadline for display
	 */
	function formatDeadline(deadline: string): string {
		const date = new Date(deadline);
		const now = new Date();
		const diff = date.getTime() - now.getTime();
		const days = Math.floor(diff / (1000 * 60 * 60 * 24));
		const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

		if (diff < 0) {
			return m['ineligibilityMessage.deadlinePassed']();
		}

		if (days === 0 && hours < 24) {
			if (hours <= 1) {
				return m['ineligibilityMessage.deadlineLessThanOneHour']();
			}
			return m['ineligibilityMessage.deadlineHoursLeft']({ hours });
		}

		if (days === 1) {
			return m['ineligibilityMessage.deadlineTomorrow']();
		}

		if (days < 7) {
			return m['ineligibilityMessage.deadlineDaysLeft']({ days });
		}

		return formatDateLongMonth(deadline);
	}

	/**
	 * Check if we should show the deadline for this next step
	 */
	const shouldShowDeadline = $derived.by(() => {
		if (!applyBefore) return false;
		const deadline = new Date(applyBefore);
		if (deadline < new Date()) return false; // Deadline passed, don't show countdown

		// Show deadline for application-related steps
		return (
			eligibility.next_step === 'request_invitation' ||
			eligibility.next_step === 'complete_questionnaire'
		);
	});

	/**
	 * Get the Lucide icon component for the current next_step
	 */
	function getIconComponent(nextStep: string | null | undefined) {
		if (!nextStep) return AlertCircle;

		const iconMap: Record<string, typeof AlertCircle> = {
			request_invitation: Mail,
			become_member: UserPlus,
			wait_for_membership_approval: Clock,
			wait_for_membership_questionnaire_evaluation: Clock,
			complete_questionnaire: ClipboardList,
			wait_for_questionnaire_evaluation: Clock,
			wait_to_retake_questionnaire: XCircle,
			wait_for_event_to_open: Bell,
			join_waitlist: Users,
			wait_for_open_spot: Clock,
			purchase_ticket: Ticket,
			rsvp: AlertCircle,
			complete_profile: UserCircle
		};

		return iconMap[nextStep] || AlertCircle;
	}

	/**
	 * Get the variant (color scheme) based on next_step
	 */
	function getVariant(
		nextStep: string | null | undefined
	): 'warning' | 'info' | 'destructive' | 'muted' {
		// Waiting/holding states keyed off the new reason codes aren't blockers
		if (isSpotsReserved || isWaitingForBatch) {
			return 'info';
		}

		if (!nextStep) return 'muted';

		// Info (waiting states)
		if (
			nextStep === 'wait_for_questionnaire_evaluation' ||
			nextStep === 'wait_for_membership_approval' ||
			nextStep === 'wait_for_membership_questionnaire_evaluation' ||
			nextStep === 'wait_for_event_to_open' ||
			nextStep === 'wait_for_open_spot'
		) {
			return 'info';
		}

		// Warning (actionable profile completion)
		if (nextStep === 'complete_profile') {
			return 'warning';
		}

		// Destructive (hard blockers)
		if (nextStep === 'wait_to_retake_questionnaire' || !eligibility.allowed) {
			// Check if it's a dead end (event finished, sold out, etc.)
			if (
				eligibility.reason?.includes('finished') ||
				eligibility.reason?.includes('Sold out') ||
				eligibility.reason?.includes('deadline has passed')
			) {
				return 'muted';
			}
			return 'destructive';
		}

		// Warning (actionable states)
		return 'warning';
	}

	/**
	 * Get header text based on reason or next_step
	 */
	function getHeaderText(): string {
		// Advanced waitlist reasons (prefer machine-readable code)
		if (isSpotsReserved) return m['ineligibilityMessage.spotsReserved.header']();
		if (isWaitingForBatch) return m['ineligibilityMessage.waitingForBatch.header']();

		// Codes with FE copy win over the prose-matching below: the backend renders
		// `reason` in its own locale, and the substring matches only recognise
		// English. Defensive here — the only emitter of a mapped code so far is the
		// purchase path, which never reaches this component.
		const byCode = getReasonCodeMessage(eligibility.reason_code);
		if (byCode) return byCode;

		// Pending membership on a members-only event (BE #1300): the user already
		// applied / submitted the membership questionnaire, so "Members only" with a
		// Join CTA would send them round the loop again.
		if (eligibility.reason_code === 'membership_application_pending')
			return m['ineligibilityMessage.membershipApplicationPending']();
		if (eligibility.reason_code === 'membership_questionnaire_pending_review')
			return m['ineligibilityMessage.membershipQuestionnaireUnderReview']();

		if (eligibility.reason) {
			// Extract the first sentence or key phrase
			const reason = eligibility.reason;

			// Map common reasons to friendly headers
			if (reason.includes('Only members')) return m['ineligibilityMessage.membersOnly']();
			if (reason.includes('invitation')) return m['ineligibilityMessage.invitationRequired']();
			if (reason.includes('Questionnaire has not been filled'))
				return m['ineligibilityMessage.questionnaireRequired']();
			if (reason.includes('Waiting for questionnaire'))
				return m['ineligibilityMessage.questionnaireUnderReview']();
			if (reason.includes('Questionnaire evaluation was insufficient'))
				return m['ineligibilityMessage.questionnaireNotPassed']();
			if (reason.includes('full profile') || reason.includes('Requires full profile'))
				return m['ineligibilityMessage.completeProfile']();
			if (reason.includes('Event is full') || reason === 'Event is full.')
				return m['ineligibilityMessage.eventFull']();
			if (reason.includes('Sold out')) return m['ineligibilityMessage.soldOut']();
			if (reason.includes('not open')) return m['ineligibilityMessage.registrationNotOpen']();
			if (reason.includes('finished')) return m['ineligibilityMessage.eventEnded']();
			if (reason.includes('application deadline has passed'))
				return m['ineligibilityMessage.applicationDeadlinePassed']();
			if (reason.includes('RSVP deadline has passed') || reason.includes('deadline has passed'))
				return m['ineligibilityMessage.rsvpDeadlinePassed']();
			if (reason.includes('Tickets are not currently on sale'))
				return m['ineligibilityMessage.ticketsNotAvailable']();

			// Fallback: use the reason as-is
			return reason;
		}

		// No reason provided, use next_step as hint
		if (eligibility.next_step === 'become_member') return m['ineligibilityMessage.membersOnly']();
		if (eligibility.next_step === 'request_invitation')
			return m['ineligibilityMessage.invitationRequired']();
		if (eligibility.next_step === 'complete_questionnaire')
			return m['ineligibilityMessage.questionnaireRequired']();
		if (eligibility.next_step === 'complete_profile')
			return m['ineligibilityMessage.completeProfile']();
		if (eligibility.next_step === 'join_waitlist') return m['ineligibilityMessage.eventFull']();
		if (eligibility.next_step === 'wait_for_open_spot')
			return m['ineligibilityMessage.onWaitlist']();

		return m['ineligibilityMessage.notEligible']();
	}

	/**
	 * Get additional explanatory text beyond the reason
	 */
	function getExplanationText(): string | null {
		const nextStep = eligibility.next_step;

		// Advanced waitlist reasons take precedence — they describe waiting/holding states
		if (isSpotsReserved) {
			if (
				eligibility.pending_offers_count &&
				eligibility.pending_offers_count > 0 &&
				eligibility.next_batch_at
			) {
				return m['ineligibilityMessage.spotsReserved.body']({
					count: eligibility.pending_offers_count,
					time: formatTime(eligibility.next_batch_at)
				});
			}
			return null;
		}

		if (isWaitingForBatch) {
			const position = eligibility.waitlist_position;
			if (position == null) return null;
			if (
				eligibility.pending_offers_count &&
				eligibility.pending_offers_count > 0 &&
				eligibility.next_batch_at
			) {
				return m['ineligibilityMessage.waitingForBatch.body']({
					position,
					count: eligibility.pending_offers_count,
					time: formatTime(eligibility.next_batch_at)
				});
			}
			return m['ineligibilityMessage.waitingForBatch.bodyNoCount']({ position });
		}

		if (nextStep === 'become_member') {
			return m['ineligibilityMessage.membersOnlyExplanation']({ organizationName });
		}

		if (nextStep === 'wait_for_membership_approval') {
			return m['ineligibilityMessage.membershipApplicationPendingExplanation']({
				organizationName
			});
		}

		if (nextStep === 'wait_for_membership_questionnaire_evaluation') {
			return m['ineligibilityMessage.membershipQuestionnaireUnderReviewExplanation']({
				organizationName
			});
		}

		if (nextStep === 'request_invitation') {
			return m['ineligibilityMessage.invitationRequiredExplanation']();
		}

		if (nextStep === 'complete_questionnaire') {
			return m['ineligibilityMessage.questionnaireRequiredExplanation']();
		}

		if (nextStep === 'wait_for_questionnaire_evaluation') {
			return m['ineligibilityMessage.questionnaireUnderReviewExplanation']();
		}

		if (nextStep === 'wait_to_retake_questionnaire') {
			return m['ineligibilityMessage.questionnaireNotPassedExplanation']();
		}

		if (nextStep === 'join_waitlist') {
			return m['ineligibilityMessage.eventFullExplanation']();
		}

		if (nextStep === 'wait_for_open_spot') {
			return m['ineligibilityMessage.onWaitlistExplanation']();
		}

		if (nextStep === 'wait_for_event_to_open') {
			return m['ineligibilityMessage.registrationNotOpenExplanation']();
		}

		// For dead ends (no next_step or no action possible)
		if (!nextStep) {
			if (eligibility.reason?.includes('finished')) {
				return m['ineligibilityMessage.eventEndedExplanation']();
			}

			if (eligibility.reason?.includes('Sold out')) {
				return m['ineligibilityMessage.soldOutExplanation']();
			}

			if (eligibility.reason?.includes('application deadline has passed')) {
				return m['ineligibilityMessage.applicationDeadlinePassedExplanation']();
			}

			if (eligibility.reason?.includes('deadline has passed')) {
				return m['ineligibilityMessage.rsvpDeadlinePassedExplanation']();
			}
		}

		return null;
	}

	/**
	 * Get the variant classes based on variant
	 */
	function getVariantClasses(variant: 'warning' | 'info' | 'destructive' | 'muted'): string {
		const classes = {
			warning: 'border-highlight/50 bg-highlight/10 text-foreground',
			info: 'border-info/40 bg-info/10 text-foreground',
			destructive: 'border-destructive/40 bg-destructive/10 text-foreground',
			muted:
				'border-muted-foreground/20 bg-muted/50 text-muted-foreground dark:border-muted-foreground/10'
		};

		return classes[variant];
	}

	// Computed values
	const IconComponent = $derived(getIconComponent(eligibility.next_step));
	const variant = $derived(getVariant(eligibility.next_step));
	const headerText = $derived(getHeaderText());
	const explanationText = $derived(getExplanationText());
</script>

<!--
  Ineligibility Message Component

  Displays comprehensive, actionable messaging when users are not eligible
  to RSVP or purchase tickets for an event.

  @component
  @example
  <IneligibilityMessage
    eligibility={eligibilityStatus}
    eventId={event.id}
    eventSlug={event.slug}
    organizationSlug={event.organization.slug}
    organizationName={event.organization.name}
  />
-->
<div
	class={cn('rounded-lg border p-4', getVariantClasses(variant), className)}
	role="status"
	aria-live="polite"
	aria-atomic="true"
>
	<!-- Icon and Header -->
	<div class="flex items-start gap-3">
		<IconComponent class="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
		<div class="flex-1 space-y-3">
			<div>
				<h3 class="text-base font-semibold">{headerText}</h3>
				{#if explanationText}
					<p class="mt-1 text-sm">{explanationText}</p>
				{/if}
			</div>

			<!-- Additional Details -->
			{#if eligibility.questionnaires_missing && eligibility.questionnaires_missing.length > 0}
				<div class="flex items-center gap-2 text-sm">
					<ClipboardList class="h-4 w-4" aria-hidden="true" />
					<p>
						{eligibility.questionnaires_missing.length}
						{eligibility.questionnaires_missing.length === 1
							? m['ineligibilityMessage.questionnaireRequired_singular']()
							: m['ineligibilityMessage.questionnaireRequired_plural']()}
					</p>
				</div>
			{/if}

			{#if eligibility.questionnaires_pending_review && eligibility.questionnaires_pending_review.length > 0}
				<div class="flex items-center gap-2 text-sm">
					<Clock class="h-4 w-4" aria-hidden="true" />
					<p>
						{eligibility.questionnaires_pending_review.length}
						{eligibility.questionnaires_pending_review.length === 1
							? m['ineligibilityMessage.questionnairePendingReview_singular']()
							: m['ineligibilityMessage.questionnairePendingReview_plural']()}
					</p>
				</div>
			{/if}

			{#if eligibility.questionnaires_failed && eligibility.questionnaires_failed.length > 0}
				<div class="flex items-center gap-2 text-sm">
					<XCircle class="h-4 w-4" aria-hidden="true" />
					<p>
						{eligibility.questionnaires_failed.length}
						{eligibility.questionnaires_failed.length === 1
							? m['ineligibilityMessage.questionnaireFailed_singular']()
							: m['ineligibilityMessage.questionnaireFailed_plural']()}
					</p>
				</div>
			{/if}

			<!-- Missing Profile Fields -->
			{#if eligibility.missing_profile_fields && eligibility.missing_profile_fields.length > 0}
				<div class="space-y-1.5">
					<p class="text-sm font-medium">
						{m['ineligibilityMessage.missingProfileFields']()}
					</p>
					<ul class="space-y-1 text-sm opacity-80">
						{#each eligibility.missing_profile_fields as field (field)}
							<li class="flex items-center gap-2">
								<span>•</span>
								<span>{getMissingProfileFieldLabel(field)}</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			{#if eligibility.retry_on}
				<RetryCountdown retryOn={eligibility.retry_on} />
			{/if}

			<!-- Application Deadline Display -->
			{#if shouldShowDeadline && applyBefore}
				<div
					class="flex items-center gap-2 rounded-md bg-highlight/10 px-3 py-2 text-sm text-foreground"
				>
					<Calendar class="h-4 w-4 shrink-0" aria-hidden="true" />
					<span>
						<strong>{m['ineligibilityMessage.applicationDeadline']()}:</strong>
						{formatDeadline(applyBefore)}
					</span>
				</div>
			{/if}

			<!-- Action Button -->
			{#if hasActionButton}
				<div class="pt-1">
					<IneligibilityActionButton
						nextStep={needsTicketsHandler && !onGetTicketsClick ? undefined : eligibility.next_step}
						{eventId}
						{eventSlug}
						{organizationSlug}
						{eventTokenDetails}
						questionnaireIds={eligibility.questionnaires_missing}
						{onInvitationRequestSuccess}
						{onWhitelistRequestSuccess}
						{onGetTicketsClick}
					/>
				</div>
			{/if}
		</div>
	</div>
</div>
