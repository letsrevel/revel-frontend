<script lang="ts">
	import { calendarAlignmentLabel } from '$lib/utils/plan-calendar';
	import * as m from '$lib/paraglide/messages.js';
	import type {
		MembershipRecordSchema,
		OrganizationMembershipRequestAdminSchema
	} from '$lib/api/generated/types.gen';
	import { resolve } from '$app/paths';
	import { Button } from '$lib/components/ui/button';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import { CheckCircle, XCircle, MessageSquare } from '@lucide/svelte';
	import { formatRelativeTime } from '$lib/utils/date';
	import UserAvatar from '$lib/components/common/UserAvatar.svelte';
	import MembershipRequestStatusBadge from './MembershipRequestStatusBadge.svelte';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import SimilarBlacklistNames from './SimilarBlacklistNames.svelte';
	import RegisterMatchHint from '$lib/components/member-register/RegisterMatchHint.svelte';
	import { authStore } from '$lib/stores/auth.svelte';
	import { planPaymentMethodLabel } from '$lib/utils/plan-payment-method';
	import { formatPlanPrice } from '$lib/utils/subscriptions';

	interface Props {
		request: OrganizationMembershipRequestAdminSchema;
		/** Owning organization — needed to build the questionnaire-submission link. */
		orgSlug: string;
		onApprove?: (request: OrganizationMembershipRequestAdminSchema) => void;
		/**
		 * Approve and link the applicant to this unlinked register entry. Resolves
		 * when the dialog may close; rejects with the refusal, shown inline.
		 */
		onApproveAndLink?: (
			request: OrganizationMembershipRequestAdminSchema,
			record: MembershipRecordSchema
		) => Promise<void>;
		onReject?: (request: OrganizationMembershipRequestAdminSchema) => void;
		isProcessing?: boolean;
		showActions?: boolean;
	}

	const {
		request,
		orgSlug,
		onApprove,
		onApproveAndLink,
		onReject,
		isProcessing = false,
		showActions = true
	}: Props = $props();

	// Dialog state
	let dialogOpen = $state(false);

	// Format created at date
	const createdAt = $derived(formatRelativeTime(request.created_at));

	// The questionnaire submission that unlocked this application, if any. The
	// `resolve()` call stays inline at each `<a href>` — the lint rule that
	// guards SvelteKit navigation only recognises it in that position.
	const submission = $derived(request.questionnaire_submission);

	// The "review pending" caveat rides in the link's accessible NAME rather than
	// in an `aria-describedby` hint. The rotor ("Links") in VoiceOver, NVDA's
	// Elements List and the JAWS links list — the way a blind admin actually jumps
	// to a link — surface the accessible name and nothing else, so a described-by
	// hint drops the one fact that makes the outcome provisional exactly in the
	// navigation mode this hint exists for.
	//
	// The localized label repeats the visible link text verbatim before adding the
	// caveat, so folding it in still satisfies WCAG 2.5.3 Label in Name; the
	// visible hint span stays put for sighted users. Do NOT also point
	// `aria-describedby` at that span — the name would then be read, then the
	// description, then the span's own static text: the same three words, thrice.
	const submissionPendingReview = $derived(submission?.evaluation_status === 'pending review');
	const submissionLinkLabel = $derived(
		submissionPendingReview ? m['membershipRequestCard.viewSubmissionPendingAria']() : undefined
	);

	// Display name
	const displayName = $derived(
		request.user.preferred_name ||
			(request.user.first_name && request.user.last_name
				? `${request.user.first_name} ${request.user.last_name}`
				: request.user.first_name || request.user.email || m['membershipRequestCard.unknownUser']())
	);

	let linkPending = $state(false);
	let linkError = $state<string | null>(null);

	// Close only once the approval resolved; a refusal stays next to the hint and
	// plain Approve remains available.
	async function handleApproveAndLink(record: MembershipRecordSchema) {
		if (!onApproveAndLink || linkPending) return;
		linkPending = true;
		linkError = null;
		try {
			await onApproveAndLink(request, record);
			dialogOpen = false;
		} catch (error) {
			linkError = error instanceof Error ? error.message : m['membershipRequestCard.linkFailed']();
		} finally {
			linkPending = false;
		}
	}

	function handleApprove() {
		if (onApprove) {
			onApprove(request);
			dialogOpen = false;
		}
	}

	function handleReject() {
		if (onReject) {
			onReject(request);
			dialogOpen = false;
		}
	}

	function openDialog() {
		linkError = null;
		dialogOpen = true;
	}

	// phone_number is not part of MinimalRevelUserSchema but may be present at runtime
	const phoneNumber = $derived((request.user as { phone_number?: string | null }).phone_number);
</script>

<!-- `article` + the requester's display name as the accessible name: specs (and
     assistive tech) can address one card among many instead of relying on a
     one-card-per-view invariant. -->
<article
	aria-label={displayName}
	class="min-w-0 rounded-lg border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
>
	<div class="space-y-3">
		<!-- Request Info -->
		<div class="flex gap-3">
			<!-- Avatar -->
			<UserAvatar
				profilePictureUrl={request.user.profile_picture_url}
				thumbnailUrl={request.user.profile_picture_thumbnail_url}
				{displayName}
				firstName={request.user.first_name}
				lastName={request.user.last_name}
				size="lg"
				class="shrink-0"
			/>

			<div class="min-w-0 flex-1">
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<h3 class="truncate font-bold text-foreground">
								{displayName}
							</h3>
							{#if request.tier}
								<span
									class="inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground"
								>
									<!-- The chip reads as a bare word to a screen reader; the prefix
									     supplies the "what is this" the visual grouping carries. -->
									<span class="sr-only">{m['membershipRequestCard.tierPrefix']()}</span>
									<span>{request.tier.name}</span>
								</span>
							{/if}
						</div>
						{#if request.user.pronouns}
							<p class="text-sm text-muted-foreground [overflow-wrap:anywhere]">
								({request.user.pronouns})
							</p>
						{/if}
						{#if request.plan}
							<p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
								<span class="sr-only">{m['membershipRequestCard.planPrefix']()}</span>
								<span class="font-medium text-foreground">{request.plan.name}</span>
								<span class="text-muted-foreground">{formatPlanPrice(request.plan)}</span>
								<StatusBadge
									tone="neutral"
									size="sm"
									label={planPaymentMethodLabel(request.plan.payment_method)}
								/>
								{#if calendarAlignmentLabel(request.plan)}
									<span class="text-muted-foreground" data-testid="plan-alignment">
										{calendarAlignmentLabel(request.plan)}
									</span>
								{/if}
							</p>
						{/if}
					</div>
				</div>

				<!-- Name Details -->
				<div class="mt-2 space-y-1 text-sm text-muted-foreground">
					{#if request.user.first_name || request.user.last_name}
						<p class="truncate">
							{#if request.user.first_name}
								<span class="font-medium">{m['membershipRequestCard.first']()}</span>
								{request.user.first_name}
							{/if}
							{#if request.user.first_name && request.user.last_name}
								<span class="mx-2">•</span>
							{/if}
							{#if request.user.last_name}
								<span class="font-medium">{m['membershipRequestCard.last']()}</span>
								{request.user.last_name}
							{/if}
						</p>
					{/if}
					{#if request.user.preferred_name}
						<p class="truncate">
							<span class="font-medium">{m['membershipRequestCard.preferred']()}</span>
							{request.user.preferred_name}
						</p>
					{/if}
				</div>

				{#if request.user.email}
					<p class="mt-2 truncate text-sm text-muted-foreground">{request.user.email}</p>
				{/if}

				{#if phoneNumber}
					<p class="mt-1 truncate text-sm text-muted-foreground">
						📞 {phoneNumber}
					</p>
				{/if}

				{#if submission}
					<p class="mt-1 text-sm">
						<a
							href={resolve(
								'/(auth)/org/[slug]/admin/questionnaires/[id]/submissions/[submission_id]',
								{
									slug: orgSlug,
									id: submission.org_questionnaire_id,
									submission_id: submission.id
								}
							)}
							class="font-medium text-primary underline underline-offset-2"
							aria-label={submissionLinkLabel}
						>
							{m['membershipRequestCard.viewSubmission']()}
						</a>
						{#if submissionPendingReview}
							<!-- Visual reinforcement only: the same words are already in the
							     link's accessible name above, and in browse mode a screen
							     reader would read the link (name and all) and then this span
							     — the caveat twice in one line. Hiding it is safe *because*
							     the name carries it; the two move together. -->
							<span class="ml-2 text-xs text-muted-foreground" aria-hidden="true">
								{m['membershipRequestCard.submissionPendingReview']()}
							</span>
						{/if}
					</p>
				{/if}

				<SimilarBlacklistNames
					entries={request.similar_blacklist_entries}
					showHint={showActions}
					class="mt-2"
				/>

				<!-- Request Date and Status -->
				<div class="mt-2 flex items-center gap-2">
					<p class="text-xs text-muted-foreground">
						{m['membershipRequestCard.requestedAt']({ time: createdAt })}
					</p>
					{#if !showActions && request.status}
						<MembershipRequestStatusBadge status={request.status} />
					{/if}
				</div>
			</div>
		</div>

		<!-- Actions -->
		{#if showActions}
			<div class="flex flex-wrap gap-2">
				<Button
					variant="outline"
					size="sm"
					onclick={openDialog}
					disabled={isProcessing}
					aria-label={m['membershipRequestCard.viewRequestAria']({ name: displayName })}
				>
					<MessageSquare class="h-4 w-4" />
					<span class="ml-2">{m['membershipRequestCard.viewRequest']()}</span>
				</Button>

				<Button
					variant="default"
					size="sm"
					onclick={handleApprove}
					disabled={isProcessing}
					aria-label={m['membershipRequestCard.approveRequestAria']({ name: displayName })}
					class="bg-success text-success-foreground hover:bg-success/90"
				>
					<CheckCircle class="h-4 w-4" />
					<span class="ml-2">{m['membershipRequestCard.approve']()}</span>
				</Button>

				<Button
					variant="destructive"
					size="sm"
					onclick={handleReject}
					disabled={isProcessing}
					aria-label={m['membershipRequestCard.rejectRequestAria']({ name: displayName })}
				>
					<XCircle class="h-4 w-4" />
					<span class="ml-2">{m['membershipRequestCard.reject']()}</span>
				</Button>
			</div>
		{:else}
			<div class="flex flex-wrap gap-2">
				<Button
					variant="outline"
					size="sm"
					onclick={openDialog}
					disabled={isProcessing}
					aria-label={m['membershipRequestCard.viewRequestAria']({ name: displayName })}
				>
					<MessageSquare class="h-4 w-4" />
					<span class="ml-2">{m['membershipRequestCard.viewRequest']()}</span>
				</Button>
			</div>
		{/if}
	</div>
</article>

<!-- Request Details Dialog -->
<Dialog open={dialogOpen} onOpenChange={(open) => (dialogOpen = open)}>
	<DialogContent class="max-h-[90vh] max-w-lg overflow-y-auto">
		<DialogHeader>
			<DialogTitle>{m['membershipRequestCard.membershipRequestFrom']()} {displayName}</DialogTitle>
			<DialogDescription>
				{m['membershipRequestCard.dialogDescription']()}
			</DialogDescription>
		</DialogHeader>

		<div class="space-y-4 py-4">
			<!-- User Information -->
			<div class="space-y-2">
				<h4 class="text-sm font-bold">{m['membershipRequestCard.applicantInformation']()}</h4>
				<dl class="space-y-1 text-sm">
					{#if request.user.first_name}
						<div class="flex gap-2">
							<dt class="font-medium text-muted-foreground">
								{m['membershipRequestCard.firstName']()}
							</dt>
							<dd class="text-foreground">{request.user.first_name}</dd>
						</div>
					{/if}
					{#if request.user.last_name}
						<div class="flex gap-2">
							<dt class="font-medium text-muted-foreground">
								{m['membershipRequestCard.lastName']()}
							</dt>
							<dd class="text-foreground">{request.user.last_name}</dd>
						</div>
					{/if}
					{#if request.user.preferred_name}
						<div class="flex gap-2">
							<dt class="font-medium text-muted-foreground">
								{m['membershipRequestCard.preferredName']()}
							</dt>
							<dd class="text-foreground">{request.user.preferred_name}</dd>
						</div>
					{/if}
					{#if request.user.pronouns}
						<div class="flex gap-2">
							<dt class="font-medium text-muted-foreground">
								{m['membershipRequestCard.pronouns']()}
							</dt>
							<dd class="min-w-0 text-foreground [overflow-wrap:anywhere]">
								{request.user.pronouns}
							</dd>
						</div>
					{/if}
					{#if request.user.email}
						<div class="flex gap-2">
							<dt class="shrink-0 font-medium text-muted-foreground">
								{m['membershipRequestCard.email']()}
							</dt>
							<!-- Wrapped, NOT truncated: this dialog exists to show the
							     applicant's details, and at a phone's dialog width `truncate`
							     hides the second half of most addresses — the half that says
							     which domain they are from. `break-all` is needed because an
							     email has no spaces to wrap at; `min-w-0` is what lets the
							     flex item shrink far enough to use it. -->
							<dd class="min-w-0 break-all text-foreground">{request.user.email}</dd>
						</div>
					{/if}
					{#if phoneNumber}
						<div class="flex gap-2">
							<dt class="font-medium text-muted-foreground">
								{m['membershipRequestCard.phone']()}
							</dt>
							<dd class="text-foreground">{phoneNumber}</dd>
						</div>
					{/if}
				</dl>
			</div>

			<SimilarBlacklistNames entries={request.similar_blacklist_entries} showHint={showActions} />

			<!-- Message -->
			{#if request.message}
				<div class="space-y-2">
					<h4 class="text-sm font-bold">{m['membershipRequestCard.message']()}</h4>
					<div
						class="rounded-lg border border-border bg-muted/50 p-3 text-sm text-foreground"
						style="white-space: pre-wrap; word-wrap: break-word;"
					>
						{request.message}
					</div>
				</div>
			{:else}
				<div class="space-y-2">
					<h4 class="text-sm font-bold">{m['membershipRequestCard.message']()}</h4>
					<p class="text-sm italic text-muted-foreground">
						{m['membershipRequestCard.noMessage']()}
					</p>
				</div>
			{/if}

			<!-- Questionnaire submission -->
			{#if submission}
				<div class="space-y-2">
					<h4 class="text-sm font-bold">{m['membershipRequestCard.questionnaire']()}</h4>
					<p class="text-sm">
						<a
							href={resolve(
								'/(auth)/org/[slug]/admin/questionnaires/[id]/submissions/[submission_id]',
								{
									slug: orgSlug,
									id: submission.org_questionnaire_id,
									submission_id: submission.id
								}
							)}
							class="font-medium text-primary underline underline-offset-2"
							aria-label={submissionLinkLabel}
						>
							{m['membershipRequestCard.viewSubmission']()}
						</a>
						{#if submissionPendingReview}
							<!-- Visual reinforcement only: the same words are already in the
							     link's accessible name above, and in browse mode a screen
							     reader would read the link (name and all) and then this span
							     — the caveat twice in one line. Hiding it is safe *because*
							     the name carries it; the two move together. -->
							<span class="ml-2 text-xs text-muted-foreground" aria-hidden="true">
								{m['membershipRequestCard.submissionPendingReview']()}
							</span>
						{/if}
					</p>
				</div>
			{/if}

			<!-- Possible register entries for this applicant (plain Approve stays below) -->
			{#if request.id && showActions && onApproveAndLink}
				<RegisterMatchHint
					slug={orgSlug}
					requestId={request.id}
					accessToken={authStore.accessToken}
					enabled={dialogOpen}
					disabled={isProcessing || linkPending}
					onApproveAndLink={handleApproveAndLink}
				/>
				{#if linkError}
					<p
						role="alert"
						class="rounded-md border border-destructive/50 bg-destructive/10 p-2 text-sm text-destructive"
						data-testid="approve-and-link-error"
					>
						{linkError}
					</p>
				{/if}
			{/if}

			<!-- Request Date -->
			<div class="text-xs text-muted-foreground">
				{m['membershipRequestCard.requestedAt']({ time: createdAt })}
			</div>
		</div>

		<DialogFooter>
			<Button variant="outline" onclick={() => (dialogOpen = false)} disabled={isProcessing}>
				{m['membershipRequestCard.close']()}
			</Button>
			{#if showActions}
				<Button variant="destructive" onclick={handleReject} disabled={isProcessing}>
					<XCircle class="mr-2 h-4 w-4" />
					{m['membershipRequestCard.reject']()}
				</Button>
				<Button
					variant="default"
					onclick={handleApprove}
					disabled={isProcessing}
					class="bg-success text-success-foreground hover:bg-success/90"
				>
					<CheckCircle class="mr-2 h-4 w-4" />
					{m['membershipRequestCard.approve']()}
				</Button>
			{/if}
		</DialogFooter>
	</DialogContent>
</Dialog>
