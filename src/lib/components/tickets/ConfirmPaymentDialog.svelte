<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { isPwycTicket, getPwycWarning } from '$lib/utils/ticket-helpers';
	import { isComplimentary } from '$lib/utils/complimentary';
	import { Input } from '$lib/components/ui/input';
	import { Button } from '$lib/components/ui/button';
	import ToneTile from '$lib/components/common/ToneTile.svelte';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import { groupSizeOf } from './ticket-group';
	import { AlertTriangle, TriangleAlert } from '@lucide/svelte';
	import type { AdminTicketSchema } from '$lib/api/generated/types.gen';

	interface Props {
		isOpen: boolean;
		ticket: AdminTicketSchema | null;
		pwycPricePaid: string;
		isPending: boolean;
		onConfirm: () => void;
		onClose: () => void;
	}

	let {
		isOpen,
		ticket,
		pwycPricePaid = $bindable(),
		isPending,
		onConfirm,
		onClose
	}: Props = $props();

	/** How many people the ticket admits (null for a single ticket). */
	const groupSize = $derived(groupSizeOf(ticket));
</script>

<!-- Confirm Payment Dialog -->
<Dialog open={isOpen && !!ticket} onOpenChange={(open) => !open && onClose()}>
	<DialogContent class="max-h-[90vh] max-w-lg overflow-y-auto">
		{#if ticket}
			{@const pwyc = isPwycTicket(ticket)}
			{@const pwycWarning = pwyc ? getPwycWarning(ticket, pwycPricePaid) : null}
			{@const pwycValid = !pwyc || (pwycPricePaid !== '' && parseFloat(pwycPricePaid) > 0)}
			<DialogHeader>
				<div class="flex items-start gap-4">
					<ToneTile tone="info" size="lg" icon={AlertTriangle} class="rounded-full" />
					<div class="flex-1 pt-1 text-left">
						<DialogTitle>{m['eventTicketsAdmin.confirmPaymentTitle']()}</DialogTitle>
						<DialogDescription class="mt-2">
							{ticket.status === 'cancelled'
								? m['eventTicketsAdmin.confirmPaymentMessageReactivate']()
								: m['eventTicketsAdmin.confirmPaymentMessageActivate']()}
						</DialogDescription>
					</div>
				</div>
			</DialogHeader>

			{#if groupSize != null}
				<p
					class="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground"
					data-testid="group-confirm-notice"
				>
					{m['groupTickets.confirmPayment.notice']({ count: groupSize })}
				</p>
			{/if}

			{#if isComplimentary(ticket.sale_source) && ticket.tier?.price_type === 'pwyc'}
				<p class="text-sm font-medium text-foreground" data-testid="complimentary-price">
					{m['ticketPrice.complimentary']()}
				</p>
			{/if}

			<!-- PWYC Price Input -->
			{#if pwyc}
				<div class="space-y-2">
					<label for="pwyc-price-input" class="block text-sm font-medium text-foreground">
						{groupSize != null
							? m['groupTickets.checkIn.groupTotalLabel']({
									currency: ticket.tier?.currency?.toUpperCase() || 'EUR'
								})
							: m['eventTicketsAdmin.amountPaidLabel']({
									currency: ticket.tier?.currency?.toUpperCase() || 'EUR'
								})}
					</label>
					<Input
						id="pwyc-price-input"
						type="text"
						inputmode="decimal"
						value={pwycPricePaid}
						oninput={(e) => {
							const sanitized = (e.currentTarget as HTMLInputElement).value
								.replace(/,/g, '.')
								.replace(/[^\d.]/g, '');
							// Keep only the first decimal point ("1.2.3" → "1.23") so the raw
							// value is always a valid decimal before it is sent as price_paid.
							const [integerPart, ...decimalParts] = sanitized.split('.');
							pwycPricePaid = decimalParts.length
								? `${integerPart}.${decimalParts.join('')}`
								: integerPart;
						}}
						placeholder={ticket.tier?.pwyc_min || '0.00'}
						aria-describedby={pwycWarning ? 'pwyc-warning' : undefined}
					/>
					{#if pwycWarning}
						<p id="pwyc-warning" class="flex items-start gap-1.5 text-sm text-foreground">
							<TriangleAlert class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
							{pwycWarning}
						</p>
					{/if}
				</div>
			{/if}

			<!-- Actions -->
			<DialogFooter class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
				<Button type="button" variant="outline" onclick={onClose}>
					{m['eventTicketsAdmin.confirmPaymentCancel']()}
				</Button>
				<Button type="button" onclick={onConfirm} disabled={isPending || !pwycValid}>
					{#if isPending}
						{m['eventTicketsAdmin.confirmingPayment']()}
					{:else}
						{m['eventTicketsAdmin.confirmPaymentButton']()}
					{/if}
				</Button>
			</DialogFooter>
		{/if}
	</DialogContent>
</Dialog>
