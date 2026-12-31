<script lang="ts">
	import { canRenameHolder } from './ticket-rename';
	import { canBlacklistHolder } from '$lib/utils/blacklist-request';
	import { openInNewTab } from '$lib/utils/open-external';
	import * as m from '$lib/paraglide/messages.js';
	import {
		staffViewDisplayName,
		secondaryEmail,
		isUnknownHolder,
		isErasedHolder
	} from '$lib/utils/user-display';
	import UnknownHolderBadge from '$lib/components/common/UnknownHolderBadge.svelte';
	import ErasedHolderBadge from '$lib/components/common/ErasedHolderBadge.svelte';
	import { getTicketStatusTone, getTicketStatusLabel } from '$lib/utils/status-colors';
	import { formatPrice } from '$lib/utils/format';
	import { formatDate } from '$lib/utils/date';
	import {
		getGuestNameIfDifferent,
		getSeatDisplay,
		getTicketPronouns,
		getTicketPrice,
		canCheckIn,
		canConfirmPayment,
		canAdminCancelTicket,
		canRefundTicketPayment,
		canUnconfirmPayment,
		getTicketPaymentLabel
	} from '$lib/utils/ticket-helpers';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import {
		Check,
		X,
		CreditCard,
		Banknote,
		Coins,
		Gift,
		ExternalLink,
		UserPlus,
		MoreVertical,
		Ban,
		Undo2,
		Armchair,
		Pencil,
		StickyNote,
		ListChecks
	} from '@lucide/svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import UserAvatar from '$lib/components/common/UserAvatar.svelte';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import RefundStatusBadge from './RefundStatusBadge.svelte';
	import GroupTicketSummary from './GroupTicketSummary.svelte';
	import TicketDiscountBadge from './TicketDiscountBadge.svelte';
	import DayMemberBadge from './DayMemberBadge.svelte';
	import { dayMemberRowLabel, dayMemberName } from './door-day-member';
	import { dayMemberBadgeState } from './day-member-badge';
	import RsvpNoteCell from '$lib/components/attendees/RsvpNoteCell.svelte';
	import SeriesPassBadge from './SeriesPassBadge.svelte';
	import { formatTicketAttributionLine } from '$lib/utils/attribution';
	import type { AdminTicketSchema } from '$lib/api';

	interface Props {
		tickets: AdminTicketSchema[];
		checkInPending: boolean;
		confirmPaymentPending: boolean;
		cancelTicketPending: boolean;
		addMemberPending: boolean;
		unconfirmPaymentPending: boolean;
		tiersLoading: boolean;
		onCheckIn: (ticket: AdminTicketSchema) => void;
		onConfirmPayment: (ticket: AdminTicketSchema) => void;
		onMakeMember: (ticket: AdminTicketSchema) => void;
		onCancelTicket: (ticket: AdminTicketSchema) => void;
		onBlacklist: (ticket: AdminTicketSchema) => void;
		onUnconfirmPayment: (ticket: AdminTicketSchema) => void;
		/** Move a seated ticket to another seat. Omit to hide the action. */
		onReseat?: (ticket: AdminTicketSchema) => void;
		/** Open the private staff-note editor for the holder (`manage_members` only). Omit to hide. */
		onEditNote?: (ticket: AdminTicketSchema) => void;
		/** Rename the holder on a ticket. Omit to hide the action. */
		onRenameHolder?: (ticket: AdminTicketSchema) => void;
		/** Refund an online payment (full/partial). Omit to hide the action. */
		onRefundTicket?: (ticket: AdminTicketSchema) => void;
		/** Read the stored checkbox answers of a ticket. Omit to hide the action. */
		onShowAnswers?: (ticket: AdminTicketSchema) => void;
	}

	const {
		tickets,
		checkInPending,
		confirmPaymentPending,
		cancelTicketPending,
		addMemberPending,
		unconfirmPaymentPending,
		tiersLoading,
		onCheckIn,
		onConfirmPayment,
		onMakeMember,
		onCancelTicket,
		onBlacklist,
		onUnconfirmPayment,
		onReseat,
		onEditNote,
		onRenameHolder,
		onRefundTicket,
		onShowAnswers
	}: Props = $props();
</script>

{#snippet paymentMethodIcon(method: string)}
	{#if method === 'online'}
		<CreditCard class="h-3 w-3" aria-hidden="true" />
	{:else if method === 'offline'}
		<Banknote class="h-3 w-3" aria-hidden="true" />
	{:else if method === 'at_the_door'}
		<Coins class="h-3 w-3" aria-hidden="true" />
	{:else if method === 'free'}
		<Gift class="h-3 w-3" aria-hidden="true" />
	{:else}
		<CreditCard class="h-3 w-3" aria-hidden="true" />
	{/if}
{/snippet}

<div class="space-y-4 md:hidden">
	{#each tickets as ticket (ticket.id)}
		{@const person = ticket.day_member}
		{@const guestName = person ? dayMemberRowLabel(person) : getGuestNameIfDifferent(ticket)}
		{@const seatInfo = getSeatDisplay(ticket)}
		{@const pronouns = getTicketPronouns(ticket)}
		{@const note = ticket.note?.trim()}
		{@const attributionLine = formatTicketAttributionLine(ticket.attribution)}
		<div class="rounded-lg border bg-card p-4">
			<div class="mb-3 flex items-start justify-between gap-2">
				<div class="flex min-w-0 flex-1 items-start gap-3">
					<UserAvatar
						profilePictureUrl={person ? null : ticket.user.profile_picture_url}
						previewUrl={person ? null : ticket.user.profile_picture_preview_url}
						thumbnailUrl={person ? null : ticket.user.profile_picture_thumbnail_url}
						displayName={person ? dayMemberName(person) : staffViewDisplayName(ticket.user)}
						firstName={person ? null : ticket.user.first_name}
						lastName={person ? null : ticket.user.last_name}
						size="md"
						clickable={true}
					/>
					<div class="min-w-0 break-words" data-testid="ticket-attendee">
						{#if guestName}
							<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
								<span class="min-w-0 font-semibold">{guestName}</span>
								{#if pronouns}
									<span class="min-w-0 text-xs text-muted-foreground">({pronouns})</span>
								{/if}
							</div>
							<div
								class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"
							>
								<span class="min-w-0">
									{m['ticketCardList.purchasedBy']({
										name: staffViewDisplayName(ticket.user)
									})}
								</span>
								{#if ticket.membership}
									<Badge variant="secondary" class="text-xs">
										{ticket.membership.tier?.name || m['memberBadge.member']()}
									</Badge>
								{/if}
							</div>
						{:else}
							<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
								<span class="min-w-0 font-semibold">{staffViewDisplayName(ticket.user)}</span>
								{#if pronouns}
									<span class="min-w-0 text-xs text-muted-foreground">({pronouns})</span>
								{/if}
								{#if ticket.membership}
									<Badge variant="secondary" class="text-xs">
										{ticket.membership.tier?.name || m['memberBadge.member']()}
									</Badge>
								{/if}
							</div>
						{/if}
						{#if secondaryEmail(ticket.user)}
							<div class="text-sm text-muted-foreground">{secondaryEmail(ticket.user)}</div>
						{:else if !ticket.user.email?.trim()}
							<div class="text-sm text-muted-foreground">N/A</div>
						{/if}
						{#if isErasedHolder(ticket.user)}
							<ErasedHolderBadge class="mt-1" />
						{:else if isUnknownHolder(ticket.user)}
							<UnknownHolderBadge class="mt-1" />
						{/if}
						{#if seatInfo}
							<div class="mt-1 text-xs text-primary">{seatInfo}</div>
						{/if}
						{#if attributionLine}
							<div class="text-xs text-muted-foreground">{attributionLine}</div>
						{/if}
						<GroupTicketSummary {ticket} class="mt-1" />
					</div>
				</div>
				<div
					class="flex min-w-0 max-w-[45%] shrink-0 flex-wrap items-start justify-end gap-1"
					data-testid="ticket-card-badges"
				>
					<StatusBadge
						tone={getTicketStatusTone(ticket.status ?? '')}
						label={getTicketStatusLabel(ticket.status ?? '')}
					/>
					<!-- Refund state renders independent of ticket status: since
					     organizer refunds, an active ticket can carry a (partial)
					     refund — never infer cancellation from refund state. -->
					<RefundStatusBadge
						status={ticket.payment?.refund_status}
						amount={ticket.payment?.refund_amount}
						currency={ticket.payment?.currency}
					/>
					{#if ticket.invoice_skipped}
						<StatusBadge
							tone="warning"
							size="sm"
							label={m['compliance.skipped.ticketBadge']()}
							data-testid="invoice-skipped-badge"
						/>
					{/if}
				</div>
			</div>

			<div class="space-y-2 text-sm">
				<div class="flex items-center justify-between">
					<span class="text-muted-foreground">{m['eventTicketsAdmin.headerTier']()}:</span>
					<span class="font-medium">{ticket.tier?.name || 'N/A'}</span>
				</div>
				{#if ticket.series_pass}
					<div class="flex justify-end">
						<SeriesPassBadge seriesPass={ticket.series_pass} />
					</div>
				{/if}
				{#if !person && dayMemberBadgeState(ticket.membership_record) !== 'hidden'}
					<div class="flex justify-end">
						<DayMemberBadge record={ticket.membership_record} />
					</div>
				{/if}
				<div class="flex items-center justify-between">
					<span class="text-muted-foreground">{m['eventTicketsAdmin.headerPrice']()}:</span>
					<div class="flex flex-col items-end">
						<span class="font-medium">
							{formatPrice(
								getTicketPrice(ticket),
								ticket.payment?.currency || ticket.tier?.currency,
								m['eventTicketsAdmin.free']()
							)}
						</span>
						<TicketDiscountBadge {ticket} />
					</div>
				</div>
				<div class="flex items-center justify-between">
					<span class="text-muted-foreground">{m['eventTicketsAdmin.labelPayment']()}</span>
					<span class="flex items-center gap-1">
						{@render paymentMethodIcon(ticket.tier?.payment_method || '')}
						{getTicketPaymentLabel(ticket)}
					</span>
				</div>
				<div class="flex items-center justify-between">
					<span class="text-muted-foreground">{m['eventTicketsAdmin.headerPurchased']()}:</span>
					<span>{formatDate(ticket.created_at)}</span>
				</div>
				{#if ticket.payment?.vat_amount != null}
					<div class="mt-2 space-y-1 border-t pt-2">
						<p class="text-xs font-medium text-muted-foreground">
							{m['tickets.vatBreakdown']()}
						</p>
						<div class="flex items-center justify-between text-xs">
							<span class="text-muted-foreground">{m['tickets.vatNet']()}:</span>
							<span class="font-mono">
								{formatPrice(
									ticket.payment.net_amount,
									ticket.payment.currency || ticket.tier?.currency
								)}
							</span>
						</div>
						<div class="flex items-center justify-between text-xs">
							<span class="text-muted-foreground">
								{m['tickets.vatLabel']({
									rate: String(ticket.payment.vat_rate ?? '')
								})}:
							</span>
							<span class="font-mono">
								{formatPrice(
									ticket.payment.vat_amount,
									ticket.payment.currency || ticket.tier?.currency
								)}
							</span>
						</div>
						{#if ticket.payment.platform_fee_net != null}
							<div class="flex items-center justify-between text-xs">
								<span class="text-muted-foreground">{m['tickets.platformFeeNet']()}:</span>
								<span class="font-mono">
									{formatPrice(
										ticket.payment.platform_fee_net,
										ticket.payment.currency || ticket.tier?.currency
									)}
								</span>
							</div>
							{#if ticket.payment.platform_fee_reverse_charge}
								<div class="flex items-center justify-between text-xs">
									<span class="text-muted-foreground">{m['tickets.reverseCharge']()}:</span>
									<span class="font-medium text-info">{m['tickets.reverseChargeYes']()}</span>
								</div>
							{/if}
						{/if}
					</div>
				{/if}
			</div>

			{#if note}
				<div class="mt-3 min-w-0 text-xs" data-testid="ticket-note">
					<span class="font-medium">{m['attendeesAdmin.noteLabel']()}:</span>
					<RsvpNoteCell {note} />
				</div>
			{/if}

			<div class="mt-3 flex flex-wrap gap-2">
				{#if canConfirmPayment(ticket)}
					<Button
						size="sm"
						variant="default"
						onclick={() => onConfirmPayment(ticket)}
						disabled={confirmPaymentPending}
						class="flex-1"
					>
						<Check class="h-4 w-4" aria-hidden="true" />
						{m['eventTicketsAdmin.actionConfirmPayment']()}
					</Button>
				{/if}
				{#if canCheckIn(ticket)}
					<Button
						size="sm"
						variant="default"
						onclick={() => onCheckIn(ticket)}
						disabled={checkInPending}
						class="flex-1"
					>
						<Check class="h-4 w-4" aria-hidden="true" />
						{m['eventTicketsAdmin.actionCheckIn']()}
					</Button>
				{/if}
				{#if onRefundTicket && canRefundTicketPayment(ticket)}
					<Button size="sm" variant="outline" onclick={() => onRefundTicket(ticket)} class="flex-1">
						<Undo2 class="h-4 w-4" aria-hidden="true" />
						{m['refundTicket.menuItem']()}
					</Button>
				{/if}
				{#if canAdminCancelTicket(ticket)}
					<Button
						size="sm"
						variant="outline"
						class="flex-1 text-destructive hover:text-destructive"
						onclick={() => onCancelTicket(ticket)}
						disabled={cancelTicketPending}
					>
						<X class="h-4 w-4" aria-hidden="true" />
						{m['ticketCardList.cancelTicket']()}
					</Button>
				{/if}
				<!-- More actions dropdown for mobile -->
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<button
								{...props}
								class="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
								aria-label={m['ticketCardList.moreActionsFor']({
									name: staffViewDisplayName(ticket.user)
								})}
							>
								<MoreVertical class="h-4 w-4" aria-hidden="true" />
							</button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						{#if !ticket.membership && ticket.user?.id && !isErasedHolder(ticket.user)}
							<DropdownMenu.Item
								onclick={() => onMakeMember(ticket)}
								disabled={addMemberPending || tiersLoading}
							>
								<UserPlus class="mr-2 h-4 w-4" aria-hidden="true" />
								{m['makeMemberAction.button']()}
							</DropdownMenu.Item>
						{/if}
						{#if ticket.tier?.payment_method === 'online' && ticket.payment?.stripe_dashboard_url}
							<DropdownMenu.Item
								onclick={() => {
									const url = ticket.payment?.stripe_dashboard_url;
									if (url) openInNewTab(url);
								}}
							>
								<ExternalLink class="mr-2 h-4 w-4" aria-hidden="true" />
								{m['ticketCardList.manageOnStripe']()}
							</DropdownMenu.Item>
						{/if}
						{#if onEditNote && ticket.user?.id && !isErasedHolder(ticket.user)}
							{#if isUnknownHolder(ticket.user)}
								<DropdownMenu.Item disabled data-testid="note-unavailable">
									<StickyNote class="mr-2 h-4 w-4" aria-hidden="true" />
									{m['unknownHolder.noteUnavailable']()}
								</DropdownMenu.Item>
							{:else}
								<DropdownMenu.Item onclick={() => onEditNote(ticket)}>
									<StickyNote class="mr-2 h-4 w-4" aria-hidden="true" />
									{m['userNote.editAction']()}
								</DropdownMenu.Item>
							{/if}
						{/if}
						{#if onShowAnswers && ticket.has_checkbox_answers}
							<DropdownMenu.Item onclick={() => onShowAnswers(ticket)}>
								<ListChecks class="mr-2 h-4 w-4" aria-hidden="true" />
								{m['checkboxes.answersTitle']()}
							</DropdownMenu.Item>
						{/if}
						{#if onRenameHolder && canRenameHolder(ticket)}
							<DropdownMenu.Item onclick={() => onRenameHolder(ticket)}>
								<Pencil class="mr-2 h-4 w-4" aria-hidden="true" />
								{m['ticketCardList.renameHolder']?.() ?? 'Rename holder'}
							</DropdownMenu.Item>
						{/if}
						{#if onReseat && ticket.seat?.id && ticket.status !== 'cancelled'}
							<DropdownMenu.Item onclick={() => onReseat(ticket)}>
								<Armchair class="mr-2 h-4 w-4" aria-hidden="true" />
								{m['ticketCardList.moveSeat']?.() ?? 'Move seat'}
							</DropdownMenu.Item>
						{/if}
						{#if canUnconfirmPayment(ticket)}
							<DropdownMenu.Item
								onclick={() => onUnconfirmPayment(ticket)}
								disabled={unconfirmPaymentPending}
							>
								<Undo2 class="mr-2 h-4 w-4" aria-hidden="true" />
								{m['eventTicketsAdmin.actionUnconfirmPayment']()}
							</DropdownMenu.Item>
						{/if}
						{#if canBlacklistHolder(ticket.user)}
							<DropdownMenu.Item
								onclick={() => onBlacklist(ticket)}
								class="text-destructive focus:text-destructive"
							>
								<Ban class="mr-2 h-4 w-4" aria-hidden="true" />
								{m['ticketCardList.blacklistUser']()}
							</DropdownMenu.Item>
						{/if}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		</div>
	{/each}
</div>
