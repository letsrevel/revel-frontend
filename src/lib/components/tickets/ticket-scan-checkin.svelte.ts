import * as m from '$lib/paraglide/messages.js';
import { createMutation } from '@tanstack/svelte-query';
import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { eventadminticketsCheckInTicket, eventadminticketsGetTicket } from '$lib/api';
import type { MemberScanResponseSchema } from '$lib/api/generated/types.gen';
import { isCheckInWindowError, isErrorDetail } from '$lib/utils/api-error-detail';
import { staffViewDisplayName } from '$lib/utils/user-display';
import { needsPaymentConfirmation } from '$lib/utils/ticket-helpers';
import { isSeriesPassCode } from '$lib/utils/series-pass-qr';
import { isMemberCode, normalizeMemberCode } from '$lib/utils/member-qr';
import { classifyCheckInResponse } from '$lib/utils/check-in-scan';
import type { ScanNote } from '$lib/components/checkin/scan-note';
import {
	checkInMembershipLine,
	scanNoteFrom,
	warnFromNote,
	warnIfBannedCheckIn
} from '$lib/components/checkin/scan-note';
import { groupSizeOf } from './ticket-group';
import { ScanError } from './scan-error';
import { CheckInWindowError, checkInWindowTitle } from './check-in-window';
import { toCheckInTicket, type CheckInDialogTicket } from './checkin-adapter';

/** A pass or member check-in refused by the window, waiting for staff to confirm or cancel. */
interface WindowOverride {
	error: CheckInWindowError;
	code: string;
	successMessage: (name: string) => string;
}

interface Options {
	/** Event id for the event-admin ticket endpoints. */
	getEventId: () => string;
	/** Bearer access token, or nullish when unauthenticated. */
	getAccessToken: () => string | null | undefined;
	/** The event's IANA timezone, for the check-in window times. */
	getTimeZone?: () => string | null | undefined;
	getOrganizationName?: () => string | null | undefined;
}

/**
 * The reason a failed ticket lookup shows staff: retrying only helps for some
 * statuses. Null when there is no specific reason (a 5xx without detail): the
 * scanner then keeps its generic "try again" text.
 */
function lookupFailureMessage(status: number | undefined, error: unknown): string | null {
	// 422 = the code is not even a valid id: request-validation jargon stays hidden.
	if (status === 404 || status === 422) return m['eventTicketsAdmin.scanError_notFound']();
	if (status === 401) return m['eventTicketsAdmin.scanError_sessionExpired']();
	if (status === 403) return m['eventTicketsAdmin.scanError_forbidden']();
	return isErrorDetail(error) ? error.detail : null;
}

/** A failed check-in request: the localized reason plus the HTTP status. */
type CheckInRequestError = Error & { status?: number; silent: true };

/**
 * The reason a failed pass or member check-in shows staff. A 401/403 uses the
 * ticket-path text. A 404/422 gets a code-neutral text: "Ticket not found for
 * this event" would be wrong for a membership card or a pass, and the backend's
 * own 404 detail is not translated.
 */
function checkInScanFailureMessage(err: unknown): string {
	const status = (err as { status?: number } | null)?.status;
	if (status === 401) return m['eventTicketsAdmin.scanError_sessionExpired']();
	if (status === 403) return m['eventTicketsAdmin.scanError_forbidden']();
	if (status === 404 || status === 422) return m['eventTicketsAdmin.scanError_invalidCode']();
	return err instanceof Error ? err.message : m['eventTicketsAdmin.checkInError']();
}

/**
 * The whole scan → check-in flow for the event tickets admin page: the QR
 * scanner modal, the confirm dialog, and the membership-card report.
 * Extracted from the route (same factory idiom as `createTicketMemberAdmin` and
 * `createTicketCancelRefundAdmin`) because that file sits within a dozen lines of
 * the 750-line Svelte cap and the `member:` namespace could not fit inside it.
 *
 * Instantiate once at component init — it uses runes — and bind the dialogs in
 * the page template to the returned accessors.
 */
export function createTicketScanCheckIn(opts: Options) {
	let showQRScanner = $state(false);
	let showCheckInDialog = $state(false);
	let ticketToCheckIn = $state<CheckInDialogTicket | null>(null);
	let checkInDialogError = $state<string | null>(null);
	/** Staff note and/or membership standing of the person just checked in (read-only, may be null). */
	let scanNote = $state<ScanNote | null>(null);

	/** Window refusal on the confirm-dialog path: the dialog shows it and offers "check in anyway". */
	let checkInWindowWarning = $state<CheckInWindowError | null>(null);
	/** Window refusal for a pass or member check-in (no dialog open): a standalone confirm. */
	let windowOverride = $state<WindowOverride | null>(null);
	let windowOverridePending = $state(false);

	/**
	 * Another prompt already owns the screen (an override, its forced retry, or a
	 * ticket dialog): a late window refusal must not replace it, or staff could
	 * force a different code than the one they are looking at. It only toasts.
	 */
	function overrideSlotTaken(): boolean {
		return !!windowOverride || windowOverridePending || !!ticketToCheckIn;
	}

	/** The membership-card report: no ticket was burned, this is information. */
	let memberReport = $state<MemberScanResponseSchema | null>(null);
	/** Set while a specific ticket row inside the member report is being resolved. */
	let pendingMemberTicketId = $state<string | null>(null);

	/** Bumped on every lookup start and scanner close, so a stale lookup can be spotted. */
	let lookupToken = 0;

	const checkInTicketMutation = createMutation(() => ({
		// `code` is a ticket UUID, a series-pass payload (`series:<uuid>`), or a
		// membership card (`member:<uuid>`). The backend resolves pass codes to the
		// holder's ticket for this event; membership cards are report-only unless
		// the member holds exactly one non-cancelled ticket.
		// `fromScan`: the scanner shows its own error, so `onError` skips the toast.
		mutationFn: async ({
			code,
			pricePaid,
			force
		}: {
			code: string;
			pricePaid?: string;
			force?: boolean;
			fromScan?: boolean;
		}) => {
			// Only the keys that are set: `undefined` when neither applies.
			const body =
				pricePaid || force
					? { ...(pricePaid ? { price_paid: pricePaid } : {}), ...(force ? { force: true } : {}) }
					: undefined;
			const response = await eventadminticketsCheckInTicket({
				path: { event_id: opts.getEventId(), code },
				body,
				headers: { Authorization: `Bearer ${opts.getAccessToken()}` }
			});

			if (response.error) {
				if (isCheckInWindowError(response.error)) {
					throw new CheckInWindowError(
						response.error,
						response.response?.status ?? 400,
						opts.getTimeZone?.() ?? undefined
					);
				}
				const errorDetail =
					(isErrorDetail(response.error) ? response.error.detail : null) ??
					m['eventTicketsAdmin.checkInError']();
				// silent: the onError below shows the specific message; without the
				// flag the global mutations.onError in +layout.svelte adds a second
				// generic "Action failed" toast for the same failure.
				const failure: CheckInRequestError = Object.assign(new Error(errorDetail), {
					status: response.response?.status,
					silent: true as const
				});
				throw failure;
			}

			return response.data;
		},
		onSuccess: (data) => {
			// A blocking dialog only for a staff note not yet read (the confirm dialog's
			// preview already showed it otherwise), carrying the membership with it.
			// A membership alone goes into the check-in toast instead.
			const outcome = classifyCheckInResponse(data);
			const viaDialog = !!ticketToCheckIn;
			const organizationName = opts.getOrganizationName?.();
			scanNote =
				outcome.kind === 'checked_in'
					? scanNoteFrom(outcome.result, {
							previewedNote: ticketToCheckIn?.private_note,
							organizationName
						})
					: null;
			if (outcome.kind === 'checked_in' && !scanNote)
				warnIfBannedCheckIn(outcome.result, organizationName);
			if (viaDialog && outcome.kind === 'checked_in' && !scanNote) {
				// Scan-initiated check-ins toast through routeScanOutcome; the confirm
				// dialog path has no toast of its own, so only add one when it has news.
				const line = checkInMembershipLine(outcome.result);
				if (line)
					toast.success(m['eventTicketsAdmin.checkInSuccessGeneric'](), { description: line });
			}
			showCheckInDialog = false;
			ticketToCheckIn = null;
			checkInDialogError = null;
			checkInWindowWarning = null;
			invalidateAll();
		},
		onError: (err, variables) => {
			// Scan-initiated: the scanner shows its own error; a toast would be a second one.
			if (variables.fromScan) return;
			if (err instanceof CheckInWindowError) {
				// The refused ticket's own dialog warns; with no dialog open (a member-report
				// ticket) a standalone confirm opens; any other case only toasts.
				if (ticketToCheckIn && ticketToCheckIn.id === variables.code) {
					checkInWindowWarning = err;
					// The warning replaces any older inline error from an earlier attempt.
					checkInDialogError = null;
				} else if (ticketToCheckIn) {
					// The refusal belongs to another ticket than the open dialog: a warning
					// there would let staff force the wrong ticket. Toast it instead.
					toast.error(checkInWindowTitle(err));
				} else if (overrideSlotTaken()) {
					toast.error(checkInWindowTitle(err));
				} else {
					memberReport = null;
					windowOverride = {
						error: err,
						code: variables.code,
						successMessage: (name) => m['memberScan.checkedInSuccess']({ name })
					};
				}
				return;
			}
			const message = err instanceof Error ? err.message : m['eventTicketsAdmin.checkInError']();
			// The dialog stays open on failure, so it shows the reason inline;
			// the toast still covers scan-initiated check-ins with no dialog.
			checkInDialogError = message;
			toast.error(message);
		}
	}));

	/**
	 * Route a 200 to the surface that should show it. A `member` outcome means
	 * NOTHING was checked in — the report replaces the success toast rather than
	 * accompanying it, or staff would walk away believing someone was admitted.
	 */
	function routeScanOutcome(payload: unknown, successMessage: (name: string) => string): void {
		const outcome = classifyCheckInResponse(payload);
		if (outcome.kind === 'member') {
			memberReport = outcome.report;
			return;
		}
		if (outcome.kind === 'checked_in') {
			// The staff-note dialog (if any) carries the membership; otherwise it
			// rides in the toast, a live region, so it is announced with the result.
			const line = scanNoteFrom(outcome.result) ? null : checkInMembershipLine(outcome.result);
			const size = groupSizeOf(outcome.result);
			const parts = [
				size != null ? m['groupTickets.checkIn.checkedInAll']({ count: size }) : null,
				line
			].filter((part): part is string => !!part);
			toast.success(successMessage(staffViewDisplayName(outcome.result.user)), {
				...(parts.length ? { description: parts.join(' ') } : {})
			});
			return;
		}
		// A 200 we cannot classify: say something true rather than nothing.
		toast.success(m['eventTicketsAdmin.checkInSuccessGeneric']());
	}

	/** Close the scanner and invalidate any lookup still in flight. */
	function closeScanner(): void {
		lookupToken++;
		showQRScanner = false;
	}

	/**
	 * Check in by a pass or member code. The scanner closes only after a success;
	 * a failure rethrows so QrCameraScanner shows its error and keeps scanning.
	 */
	async function checkInByScan(
		code: string,
		successMessage: (name: string) => string
	): Promise<void> {
		const token = lookupToken;
		let data: unknown;
		try {
			data = await checkInTicketMutation.mutateAsync({ code, fromScan: true });
		} catch (err) {
			if (err instanceof CheckInWindowError) {
				const stale = token !== lookupToken;
				if ((stale && showQRScanner) || overrideSlotTaken()) {
					// A newer scan session (scanner reopened), an open override or a
					// ticket dialog owns the screen: do not replace it with this refusal.
					// Toast it instead.
					toast.error(checkInWindowTitle(err));
					throw new ScanError(checkInWindowTitle(err), { cause: err });
				}
				// Not a scan failure: ask staff. Close the scanner like a success would
				// (when staff closed it meanwhile, nothing newer exists: still ask).
				if (!stale) closeScanner();
				windowOverride = { error: err, code, successMessage };
				return;
			}
			const reason = checkInScanFailureMessage(err);
			// The scanner is gone, so its error is unseen: the toast is the only feedback.
			if (token !== lookupToken) toast.error(reason);
			throw new ScanError(reason, { cause: err });
		}
		// Staff closed or reopened the scanner meanwhile: leave the newer session
		// alone. The check-in happened, so its result is still shown.
		if (token === lookupToken) closeScanner();
		routeScanOutcome(data, successMessage);
	}

	/**
	 * Handle a scanned or hand-typed code.
	 *
	 * Ticket QRs carry a bare UUID we can preview via GET before confirming.
	 * Series-pass and membership QRs have no preview endpoint, so they go straight
	 * to the check-in endpoint, which decides what (if anything) to burn.
	 */
	async function handleQRScan(code: string): Promise<void> {
		if (isMemberCode(code)) {
			return checkInByScan(normalizeMemberCode(code), (name) =>
				m['memberScan.checkedInSuccess']({ name })
			);
		}

		if (isSeriesPassCode(code)) {
			return checkInByScan(code, (name) => m['eventTicketsAdmin.passCheckInSuccess']({ name }));
		}

		// No catch here: a failed lookup must reject. QrCameraScanner treats a
		// resolved onScan as a success ("Scan successful", camera left stopped); a
		// rejection makes it log the error, show its processing error and resume
		// the camera (#1305).
		const token = ++lookupToken;
		const response = await eventadminticketsGetTicket({
			path: { event_id: opts.getEventId(), ticket_id: code },
			headers: { Authorization: `Bearer ${opts.getAccessToken()}` }
		});

		// The scanner was closed (or reopened for a newer lookup) meanwhile: drop it.
		if (token !== lookupToken) return;

		if (response.error || !response.data) {
			const reason = lookupFailureMessage(response.response?.status, response.error);
			if (reason) throw new ScanError(reason, { cause: response.error });
			throw new Error('Ticket lookup failed', { cause: response.error });
		}

		ticketToCheckIn = toCheckInTicket(response.data);
		checkInDialogError = null;
		checkInWindowWarning = null;
		showCheckInDialog = true;
		closeScanner();
	}

	/** Open the confirm dialog for a ticket picked from the table. */
	function openCheckIn(ticket: Parameters<typeof toCheckInTicket>[0]): void {
		ticketToCheckIn = toCheckInTicket(ticket);
		checkInDialogError = null;
		checkInWindowWarning = null;
		showCheckInDialog = true;
	}

	function submitCheckIn(pricePaid?: string, submitOpts?: { force?: boolean }): void {
		if (ticketToCheckIn) {
			checkInTicketMutation.mutate({
				code: ticketToCheckIn.id,
				pricePaid,
				...(submitOpts?.force ? { force: true } : {})
			});
		}
	}

	function closeCheckIn(): void {
		showCheckInDialog = false;
		ticketToCheckIn = null;
		checkInDialogError = null;
		checkInWindowWarning = null;
	}

	/** Staff confirmed: repeat the pass or member check-in with `force`. */
	async function confirmWindowOverride(): Promise<void> {
		const pending = windowOverride;
		if (!pending || windowOverridePending) return;
		windowOverridePending = true;
		try {
			const data = await checkInTicketMutation.mutateAsync({
				code: pending.code,
				force: true,
				fromScan: true
			});
			routeScanOutcome(data, pending.successMessage);
		} catch (err) {
			toast.error(checkInScanFailureMessage(err));
		} finally {
			// Clear only the prompt this retry consumed.
			if (windowOverride === pending) windowOverride = null;
			windowOverridePending = false;
		}
	}

	function cancelWindowOverride(): void {
		if (windowOverridePending) return;
		windowOverride = null;
	}

	/**
	 * Check in one specific ticket chosen from the multiple-tickets member report.
	 *
	 * The backend refuses to GUESS which of several tickets to burn; a human
	 * picking one is not a guess. It still cannot be a blind POST: a PENDING
	 * Pay-What-You-Can ticket needs a price, and `MemberScanTicketSummarySchema`
	 * carries no tier or payment-method fields to tell us so. We therefore fetch
	 * the full ticket first and hand the PWYC case to the dialog that already does
	 * price entry.
	 *
	 * Deciding BEFORE the request, rather than escalating on the 400, is
	 * deliberate: that error message is localized server-side, so matching on its
	 * text would work in English and silently fail in the other five locales.
	 */
	async function checkInMemberTicket(ticketId: string): Promise<void> {
		if (pendingMemberTicketId) return;
		pendingMemberTicketId = ticketId;
		try {
			const response = await eventadminticketsGetTicket({
				path: { event_id: opts.getEventId(), ticket_id: ticketId },
				headers: { Authorization: `Bearer ${opts.getAccessToken()}` }
			});

			if (response.error || !response.data) {
				toast.error(m['eventTicketsAdmin.checkInError']());
				return;
			}

			// A pending PWYC ticket needs a price (a group ticket included: one price
			// for the whole group), so the dialog handles it.
			if (needsPaymentConfirmation(response.data)) {
				memberReport = null;
				openCheckIn(response.data);
				return;
			}

			checkInTicketMutation.mutate(
				{ code: ticketId },
				{
					onSuccess: (data) => {
						memberReport = null;
						routeScanOutcome(data, (name) => m['memberScan.checkedInSuccess']({ name }));
					}
				}
			);
		} finally {
			pendingMemberTicketId = null;
		}
	}

	function closeMemberReport(): void {
		memberReport = null;
	}

	return {
		get showQRScanner() {
			return showQRScanner;
		},
		set showQRScanner(value: boolean) {
			if (!value) lookupToken++;
			showQRScanner = value;
		},
		get showCheckInDialog() {
			return showCheckInDialog;
		},
		get ticketToCheckIn() {
			return ticketToCheckIn;
		},
		get checkInDialogError() {
			return checkInDialogError;
		},
		get checkInPending() {
			return checkInTicketMutation.isPending;
		},
		get checkInWindowWarning() {
			return checkInWindowWarning;
		},
		get windowOverride() {
			return windowOverride;
		},
		get windowOverridePending() {
			return windowOverridePending;
		},
		confirmWindowOverride,
		cancelWindowOverride,
		get scanNote() {
			return scanNote;
		},
		dismissScanNote(): void {
			warnFromNote(scanNote);
			scanNote = null;
		},
		get memberReport() {
			return memberReport;
		},
		get pendingMemberTicketId() {
			return pendingMemberTicketId;
		},
		handleQRScan,
		openCheckIn,
		submitCheckIn,
		closeCheckIn,
		checkInMemberTicket,
		closeMemberReport
	};
}
