<script lang="ts">
	import { needsPaymentConfirmation } from '$lib/utils/ticket-helpers';
	import QRScannerModal from '$lib/components/tickets/QRScannerModal.svelte';
	import CheckInDialog from '$lib/components/tickets/CheckInDialog.svelte';
	import MemberScanResultDialog from '$lib/components/members/MemberScanResultDialog.svelte';
	import type { createTicketScanCheckIn } from '$lib/components/tickets/ticket-scan-checkin.svelte';
	import CheckInWindowDialog from './CheckInWindowDialog.svelte';
	import CheckedInNoteDialog from './CheckedInNoteDialog.svelte';
	import DayMemberCheckInDialog from './DayMemberCheckInDialog.svelte';

	/** Every dialog of the check-in flow of the event tickets admin page. */
	interface Props {
		flow: ReturnType<typeof createTicketScanCheckIn>;
		organizationName: string;
	}

	const { flow, organizationName }: Props = $props();
</script>

<!-- Check-in Confirmation Dialog -->
<CheckInDialog
	isOpen={flow.showCheckInDialog}
	ticket={flow.ticketToCheckIn}
	needsPaymentConfirmation={flow.ticketToCheckIn
		? needsPaymentConfirmation(flow.ticketToCheckIn)
		: false}
	onConfirm={flow.submitCheckIn}
	onCancel={flow.closeCheckIn}
	isLoading={flow.checkInPending}
	errorMessage={flow.checkInDialogError}
	{organizationName}
	windowWarning={flow.checkInWindowWarning}
	onForce={(pricePaid) => flow.submitCheckIn(pricePaid, { force: true })}
/>

<!-- Pass or member scan refused by the check-in window: confirm to override -->
<CheckInWindowDialog
	open={!!flow.windowOverride}
	error={flow.windowOverride?.error ?? null}
	pending={flow.windowOverridePending}
	onConfirm={flow.confirmWindowOverride}
	onCancel={flow.cancelWindowOverride}
/>

<!-- Refused because of the person of a ticket that somebody else bought -->
<DayMemberCheckInDialog
	question={flow.personQuestion}
	pending={flow.personQuestionPending}
	errorMessage={flow.personQuestionError}
	{organizationName}
	onConfirmPerson={flow.confirmPerson}
	onWithoutMembership={flow.checkInWithoutMembership}
	onCancel={flow.cancelPersonQuestion}
/>

<!-- Membership card scanned: a REPORT, not a check-in. Opens only when the
     backend burned nothing — the exactly-one-ticket case returns a normal
     check-in result and never reaches here. -->
<MemberScanResultDialog
	report={flow.memberReport}
	pendingTicketId={flow.pendingMemberTicketId}
	onCheckInTicket={flow.checkInMemberTicket}
	onClose={flow.closeMemberReport}
/>

<!-- QR Scanner Modal -->
<QRScannerModal
	isOpen={flow.showQRScanner}
	onClose={() => (flow.showQRScanner = false)}
	onScan={flow.handleQRScan}
/>

<!-- Staff note returned by a successful scan check-in (read-only) -->
<CheckedInNoteDialog note={flow.scanNote} onClose={flow.dismissScanNote} />
