<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { staffViewDisplayName } from '$lib/utils/user-display';
	import { loadTicketAnswers } from '$lib/utils/stored-checkbox-answers';
	import type { AdminTicketSchema } from '$lib/api/generated/types.gen';
	import StoredCheckboxAnswersDialog from '$lib/components/common/StoredCheckboxAnswersDialog.svelte';
	import UserNoteDialog from '$lib/components/members/UserNoteDialog.svelte';
	import AdminCancelTicketDialog from './AdminCancelTicketDialog.svelte';
	import RefundTicketDialog from './RefundTicketDialog.svelte';
	import RenameTicketHolderDialog from './RenameTicketHolderDialog.svelte';
	import ReseatDialog from './ReseatDialog.svelte';
	import { groupSizeOf } from './ticket-group';
	import { canRenameHolder } from './ticket-rename';
	import type { createTicketCancelRefundAdmin } from './ticket-cancel-refund-admin.svelte';

	/** The dialogs of the admin tickets page that act on the ticket of one row. */
	interface Props {
		eventId: string;
		organizationSlug: string;
		accessToken: string | null;
		canManageMembers: boolean;
		cancelRefund: ReturnType<typeof createTicketCancelRefundAdmin>;
		ticketToReseat: AdminTicketSchema | null;
		ticketToRename: AdminTicketSchema | null;
		ticketForNote: AdminTicketSchema | null;
		ticketForAnswers: AdminTicketSchema | null;
	}

	let {
		eventId,
		organizationSlug,
		accessToken,
		canManageMembers,
		cancelRefund,
		ticketToReseat = $bindable(),
		ticketToRename = $bindable(),
		ticketForNote = $bindable(),
		ticketForAnswers = $bindable()
	}: Props = $props();
</script>

<!-- Reseat (move seat) Dialog -->
<ReseatDialog
	open={!!ticketToReseat}
	ticket={ticketToReseat}
	{eventId}
	{accessToken}
	onClose={() => (ticketToReseat = null)}
	onReseated={() => invalidateAll()}
/>

<!-- Private staff note editor (manage_members only) -->
{#if canManageMembers && ticketForNote?.user?.id}
	<UserNoteDialog
		slug={organizationSlug}
		userId={ticketForNote.user.id}
		displayName={staffViewDisplayName(ticketForNote.user)}
		{accessToken}
		onClose={() => (ticketForNote = null)}
	/>
{/if}

<!-- Stored checkbox answers (read-only) -->
{#if ticketForAnswers?.id}
	{@const ticketId = ticketForAnswers.id}
	<StoredCheckboxAnswersDialog
		name={ticketForAnswers.guest_name?.trim() || staffViewDisplayName(ticketForAnswers.user)}
		queryKey={['event-admin', eventId, 'ticket-checkbox-answers', ticketId]}
		load={() => loadTicketAnswers({ eventId, id: ticketId, accessToken })}
		onClose={() => (ticketForAnswers = null)}
	/>
{/if}

<!-- Rename holder Dialog -->
{#if ticketToRename?.id && canRenameHolder(ticketToRename)}
	<RenameTicketHolderDialog
		open={true}
		ticketId={ticketToRename.id}
		{eventId}
		currentName={ticketToRename.guest_name?.trim() ?? ''}
		groupMembers={ticketToRename.group_members}
		requireName={!!ticketToRename.tier?.require_guest_names}
		{accessToken}
		onClose={() => (ticketToRename = null)}
		onRenamed={() => invalidateAll()}
	/>
{/if}

<!-- Refund payment Dialog -->
{#if cancelRefund.ticketToRefund?.id}
	<RefundTicketDialog
		open={cancelRefund.showRefundDialog}
		ticketId={cancelRefund.ticketToRefund.id}
		groupSize={groupSizeOf(cancelRefund.ticketToRefund)}
		{eventId}
		{accessToken}
		onClose={cancelRefund.closeRefund}
		onRefunded={() => invalidateAll()}
	/>
{/if}

<!-- Cancel paid ticket Dialog (optional refund alongside cancellation: a Stripe
     refund online, a recorded one for offline / at-the-door, #960) -->
{#if cancelRefund.ticketToCancelWithRefund?.id}
	<AdminCancelTicketDialog
		open={cancelRefund.showRefundCancelDialog}
		ticketId={cancelRefund.ticketToCancelWithRefund.id}
		groupSize={groupSizeOf(cancelRefund.ticketToCancelWithRefund)}
		{eventId}
		{accessToken}
		onClose={cancelRefund.closeRefundCancel}
		onCancelled={() => invalidateAll()}
	/>
{/if}
