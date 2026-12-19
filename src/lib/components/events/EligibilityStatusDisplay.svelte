<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { EventUserEligibility, EventTokenPreviewSchema } from '$lib/api/generated/types.gen';
	import {
		getEligibilityExplanation,
		formatRetryDate,
		getNextStepMessage,
		getMissingProfileFieldLabel
	} from '$lib/utils/eligibility';
	import {
		CheckCircle2,
		XCircle,
		AlertCircle,
		Clock,
		ClipboardList,
		Mail,
		UserPlus,
		ListPlus,
		Bell,
		ArrowUpCircle,
		Calendar,
		ShieldCheck,
		UserCircle,
		Ticket
	} from '@lucide/svelte';
	import { cn } from '$lib/utils/cn';
	import { formatDateLongMonth } from '$lib/utils/date';
	import IneligibilityActionButton from './IneligibilityActionButton.svelte';

	interface Props {
		eligibility: EventUserEligibility;
		eventId?: string;
		eventSlug?: string;
		organizationSlug?: string;
		organizationName?: string;
		eventName?: string;
		eventTokenDetails?: EventTokenPreviewSchema | null;
		applyBefore?: string | null;
		/** The event's IANA timezone, so the absolute deadline date renders event-local (#474). */
		timezone?: string | null;
		onInvitationRequestSuccess?: () => void;
		onWhitelistRequestSuccess?: () => void;
		/** Opens the ticket-tier purchase modal (for the `purchase_ticket` step). */
		onGetTicketsClick?: () => void;
		class?: string;
	}

	const {
		eligibility,
		eventId,
		eventSlug,
		organizationSlug,
		organizationName,
		eventName,
		eventTokenDetails,
		applyBefore,
		timezone,
		onInvitationRequestSuccess,
		onWhitelistRequestSuccess,
		onGetTicketsClick,
		class: className
	}: Props = $props();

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

		return formatDateLongMonth(deadline, timezone ?? undefined);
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

	// Get icon component based on next_step
	const IconComponent = $derived.by(() => {
		if (eligibility.allowed) return CheckCircle2;
		if (!eligibility.next_step) return XCircle;

		const iconMap = {
			rsvp: CheckCircle2,
			purchase_ticket: CheckCircle2,
			complete_questionnaire: ClipboardList,
			wait_for_questionnaire_evaluation: Clock,
			wait_to_retake_questionnaire: Clock,
			request_invitation: Mail,
			wait_for_invitation_approval: Clock,
			become_member: UserPlus,
			wait_for_membership_approval: Clock,
			wait_for_membership_questionnaire_evaluation: Clock,
			join_waitlist: ListPlus,
			wait_for_open_spot: Clock,
			wait_for_event_to_open: Bell,
			upgrade_membership: ArrowUpCircle,
			choose_another_tier: Ticket,
			request_whitelist: ShieldCheck,
			wait_for_whitelist_approval: Clock,
			complete_profile: UserCircle
		};

		return iconMap[eligibility.next_step] || AlertCircle;
	});

	// Get color variant based on allowed status
	const variant = $derived(eligibility.allowed ? 'success' : 'warning');

	// Format retry date if applicable
	const retryText = $derived.by(() => {
		if (eligibility.retry_on) {
			return formatRetryDate(eligibility.retry_on);
		}
		return null;
	});
</script>

<div
	class={cn(
		'rounded-lg border-2 p-4',
		variant === 'success' && 'border-success/40 bg-success/10',
		variant === 'warning' && 'border-highlight/50 bg-highlight/10',
		className
	)}
	role="status"
	aria-live="polite"
>
	<div class="flex gap-3">
		<!-- Icon -->
		<div
			class={cn(
				'shrink-0',
				variant === 'success' && 'text-success',
				variant === 'warning' && 'text-highlight-foreground dark:text-highlight'
			)}
		>
			<IconComponent class="h-6 w-6" aria-hidden="true" />
		</div>

		<!-- Content -->
		<div class="flex-1 space-y-2">
			<!-- Main Message -->
			<div class="font-semibold">
				{getEligibilityExplanation(eligibility)}
			</div>

			<!-- Next Step Explanation -->
			{#if eligibility.next_step && !eligibility.allowed}
				<div class="text-sm text-muted-foreground">
					{getNextStepMessage(eligibility.next_step)}
				</div>
			{/if}

			<!-- Missing Questionnaires -->
			{#if eligibility.questionnaires_missing && eligibility.questionnaires_missing.length > 0}
				<div class="mt-2 flex items-center gap-2 text-sm">
					<ClipboardList class="h-4 w-4" aria-hidden="true" />
					<p>
						{m['eligibilityStatusDisplay.questionnairesRequired']({
							count: eligibility.questionnaires_missing.length
						})}
					</p>
				</div>
			{/if}

			<!-- Pending Review Questionnaires -->
			{#if eligibility.questionnaires_pending_review && eligibility.questionnaires_pending_review.length > 0}
				<div class="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
					<Clock class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
					<span>
						{m['eligibilityStatusDisplay.questionnairesPendingReview']({
							count: eligibility.questionnaires_pending_review.length
						})}
					</span>
				</div>
			{/if}

			<!-- Failed Questionnaires -->
			{#if eligibility.questionnaires_failed && eligibility.questionnaires_failed.length > 0}
				<div class="mt-2 flex items-center gap-2 text-sm text-destructive">
					<XCircle class="h-4 w-4" aria-hidden="true" />
					<p>
						{m['eligibilityStatusDisplay.questionnairesFailed']({
							count: eligibility.questionnaires_failed.length
						})}
					</p>
				</div>
				{#if retryText}
					<div class="mt-2 text-sm text-muted-foreground">
						{m['eligibility.canRetry']({ date: retryText })}
					</div>
				{/if}
			{/if}

			<!-- Missing Profile Fields -->
			{#if eligibility.missing_profile_fields && eligibility.missing_profile_fields.length > 0}
				<div class="mt-2 space-y-1.5">
					<p class="text-sm font-medium">
						{m['eligibilityStatusDisplay.missingProfileFields']()}
					</p>
					<ul class="space-y-1 text-sm text-muted-foreground">
						{#each eligibility.missing_profile_fields as field (field)}
							<li class="flex items-center gap-2">
								<span class="text-primary">•</span>
								<span>{getMissingProfileFieldLabel(field)}</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			<!-- Retry Date -->
			{#if retryText && !eligibility.questionnaires_failed}
				<div class="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
					<Clock class="h-4 w-4 shrink-0" aria-hidden="true" />
					<span>{m['eligibilityStatusDisplay.available']()} {retryText}</span>
				</div>
			{/if}

			<!-- Application Deadline Display -->
			{#if shouldShowDeadline && applyBefore}
				<div
					class="mt-2 flex items-center gap-2 rounded-md bg-highlight/10 px-3 py-2 text-sm text-foreground"
				>
					<Calendar class="h-4 w-4 shrink-0" aria-hidden="true" />
					<span>
						<strong>{m['ineligibilityMessage.applicationDeadline']()}:</strong>
						{formatDeadline(applyBefore)}
					</span>
				</div>
			{/if}

			<!-- Action Button -->
			{#if (eligibility.next_step || (eventTokenDetails && eventTokenDetails.grants_invitation)) && !eligibility.allowed && eventId && eventSlug && organizationSlug}
				<div class="mt-3">
					<IneligibilityActionButton
						nextStep={eligibility.next_step}
						{eventId}
						{eventSlug}
						{organizationSlug}
						{organizationName}
						{eventName}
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
