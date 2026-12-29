<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { UserTicketSchema } from '$lib/api/generated/types.gen';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import { AlertCircle, X } from '@lucide/svelte';

	/** The "pending payment" box of MyTicketModal. */
	interface Props {
		ticket: UserTicketSchema;
		/** Pending tickets that share this ticket's payment. */
		ticketsInGroup: number;
		canResumePayment: boolean;
		onResumePayment?: (paymentId: string) => void;
		isResumingPayment: boolean;
		onCancelReservation?: (paymentId: string) => void;
		isCancellingReservation: boolean;
	}

	const {
		ticket,
		ticketsInGroup,
		canResumePayment,
		onResumePayment,
		isResumingPayment,
		onCancelReservation,
		isCancellingReservation
	}: Props = $props();
</script>

<!-- Pending Payment Banner. Tint/text pair mirrors ToneTile's audited
     warning tokens (bg-highlight/20, text-highlight-foreground light /
     text-highlight dark). Hand-verified on THIS surface (bg-highlight/20
     composited over --background — DialogContent uses bg-background,
     not bg-card, unlike MyTicket's Card): 12.56:1 light, 6.65:1 dark. -->
<div class="rounded-lg border border-highlight/40 bg-highlight/20 p-4" role="alert">
	<div class="flex items-start gap-3">
		<AlertCircle
			class="h-5 w-5 shrink-0 text-highlight-foreground dark:text-highlight"
			aria-hidden="true"
		/>
		<div class="flex-1">
			<p class="font-bold text-highlight-foreground dark:text-highlight">
				{#if ticketsInGroup > 1}
					{m['myTicketModal.ticketsPendingPayment']({ count: ticketsInGroup })}
				{:else}
					{m['myTicketModal.pendingPayment']()}
				{/if}
			</p>
			<p class="mt-1 text-sm text-highlight-foreground dark:text-highlight">
				{#if ticket.tier?.payment_method === 'online'}
					{ticketsInGroup > 1
						? m['myTicketModal.pendingOnlinePlural']()
						: m['myTicketModal.pendingOnline']()}
				{:else if ticket.tier?.payment_method === 'offline'}
					{ticketsInGroup > 1
						? m['myTicketModal.pendingOfflinePlural']()
						: m['myTicketModal.pendingOffline']()}
				{:else}
					{ticketsInGroup > 1
						? m['myTicketModal.pendingGenericPlural']()
						: m['myTicketModal.pendingGeneric']()}
				{/if}
			</p>

			<!-- Manual Payment Instructions -->
			{#if ticket.tier?.payment_method !== 'online' && ticket.tier?.manual_payment_instructions}
				<div class="mt-3 rounded-md border border-highlight/40 bg-card p-3">
					<p class="text-sm font-bold text-foreground">
						{m['myTicketModal.paymentInstructions']()}
					</p>
					<MarkdownContent
						content={ticket.tier.manual_payment_instructions}
						class="mt-1 text-sm text-muted-foreground"
					/>
				</div>
			{/if}

			<!-- Action Buttons for Online Payments -->
			{#if canResumePayment && ticket.payment?.id}
				{@const paymentId = ticket.payment.id}
				<div class="mt-3 flex flex-wrap gap-2">
					{#if onResumePayment}
						<button
							onclick={() => onResumePayment(paymentId)}
							disabled={isResumingPayment || isCancellingReservation}
							class="inline-flex items-center gap-2 rounded-md bg-highlight px-4 py-2 text-sm font-medium text-highlight-foreground shadow-sm hover:bg-highlight/90 focus:outline-none focus:ring-2 focus:ring-highlight focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if isResumingPayment}
								<div
									class="h-4 w-4 animate-spin rounded-full border-2 border-highlight-foreground border-t-transparent"
									aria-hidden="true"
								></div>
								{m['myTicketModal.processing']()}
							{:else}
								{m['myTicketModal.resumePayment']()}
							{/if}
						</button>
					{/if}
					{#if onCancelReservation}
						<button
							onclick={() => onCancelReservation(paymentId)}
							disabled={isResumingPayment || isCancellingReservation}
							class="inline-flex items-center gap-2 rounded-md border border-highlight/60 bg-transparent px-4 py-2 text-sm font-medium text-foreground shadow-sm hover:bg-highlight/10 focus:outline-none focus:ring-2 focus:ring-highlight focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if isCancellingReservation}
								<div
									class="h-4 w-4 animate-spin rounded-full border-2 border-foreground border-t-transparent"
									aria-hidden="true"
								></div>
								{m['myTicketModal.cancelling']()}
							{:else}
								<X class="h-4 w-4" aria-hidden="true" />
								{m['myTicketModal.cancelReservation']()}
							{/if}
						</button>
					{/if}
				</div>
			{/if}
		</div>
	</div>
</div>
