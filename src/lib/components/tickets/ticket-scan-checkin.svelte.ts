import * as m from '$lib/paraglide/messages.js';
import { createMutation } from '@tanstack/svelte-query';
import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import type { MemberScanResponseSchema } from '$lib/api/generated/types.gen';
import { needsPaymentConfirmation } from '$lib/utils/ticket-helpers';
import { isSeriesPassCode } from '$lib/utils/series-pass-qr';
import { isMemberCode, normalizeMemberCode } from '$lib/utils/member-qr';
import { isDayMemberCode, normalizeDayMemberCode } from '$lib/utils/day-member-qr';
import { classifyCheckInResponse } from '$lib/utils/check-in-scan';
import {
	checkInMembershipLine,
	noteOrBannedWarning,
	scanNoteFrom
} from '$lib/components/checkin/scan-note';
import { createScanNoteState } from '$lib/components/checkin/scan-note-state.svelte';
import { groupSizeOf } from './ticket-group';
import { ScanError } from './scan-error';
import { CheckInWindowError } from './check-in-window';
import { checkedInName, DayMemberCheckInError } from './door-day-member';
import {
	checkInRefusalTitle,
	checkInScanFailureMessage,
	isCheckInRefusal,
	lookupFailureMessage,
	requestCheckIn,
	type CheckInAttempt
} from './checkin-request';
import { createCheckInQuestion } from './checkin-question.svelte';
import { toCheckInTicket, type CheckInDialogTicket } from './checkin-adapter';
import { addPersonToRefusal, fetchDoorTicket } from './door-ticket-lookup';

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
 * The whole scan → check-in flow for the event tickets admin page: the QR
 * scanner modal, the confirm dialog, and the membership-card report.
 *
 * Extracted from the route (same factory idiom as `createTicketMemberAdmin` and
 * `createTicketCancelRefundAdmin`) because that file sits within a dozen lines of
 * the 750-line Svelte cap and the `member:` namespace could not fit inside it.
 *
 * Instantiate once at component init — it uses runes — and bind the dialogs in
 * the page template to the returned accessors.
 */
/** Any dialog of the page, also one that this flow does not own; one that fades out does not count. */
function otherDialogOpen(): boolean {
	return !!document.querySelector(
		':is([role="dialog"], [role="alertdialog"]):not([data-state="closed"])'
	);
}

export function createTicketScanCheckIn(opts: Options) {
	let showQRScanner = $state(false);
	let showCheckInDialog = $state(false);
	let ticketToCheckIn = $state<CheckInDialogTicket | null>(null);
	/** The code that opened the dialog: the person's own `guest:` code, else the ticket id. */
	let dialogCode = '';
	let checkInDialogError = $state<string | null>(null);
	/** Staff note and/or membership standing of the person just checked in (read-only, may be null). */
	const scanNotes = createScanNoteState();

	/** Window refusal on the confirm-dialog path: the dialog shows it and offers "check in anyway". */
	let checkInWindowWarning = $state<CheckInWindowError | null>(null);
	/** A refusal with no confirm dialog of its own: a standalone question. */
	const question = createCheckInQuestion({
		send: (attempt) => checkInTicketMutation.mutateAsync({ ...attempt, fromScan: true }),
		onDone: (data, asked) =>
			routeScanOutcome(data, asked.successMessage, asked.attempt.preview?.note)
	});

	/**
	 * Another prompt already owns the screen (a question, its retry, or a ticket
	 * dialog): a late refusal must not replace it, or staff could answer for a
	 * different code than the one they are looking at. It only toasts.
	 */
	function promptSlotTaken(): boolean {
		return question.isOpen || !!ticketToCheckIn;
	}

	/** The membership-card report: no ticket was burned, this is information. */
	let memberReport = $state<MemberScanResponseSchema | null>(null);
	/** Set while a specific ticket row inside the member report is being resolved. */
	let pendingMemberTicketId = $state<string | null>(null);

	/** Bumped on every lookup, dialog open and scanner close, to spot a stale lookup. */
	let lookupToken = 0;
	/** A list row's ticket detail is loading. */
	let rowLookupPending = $state(false);

	const target = () => ({ eventId: opts.getEventId(), accessToken: opts.getAccessToken() });

	const checkInTicketMutation = createMutation(() => ({
		// `code` is a ticket UUID, a series-pass payload (`series:<uuid>`), the own code
		// of a person whose ticket somebody else bought (`guest:<uuid>`), or a
		// membership card (`member:<uuid>`). The backend resolves pass codes to the
		// holder's ticket for this event; membership cards are report-only unless
		// the member holds exactly one non-cancelled ticket.
		// `fromScan`: the caller shows its own error, so `onError` skips the toast.
		mutationFn: async (attempt: CheckInAttempt & { fromScan?: boolean }) => {
			const at = { ...target(), timeZone: opts.getTimeZone?.() };
			try {
				return await requestCheckIn(at, attempt);
			} catch (err) {
				await addPersonToRefusal(err, attempt, at);
				throw err;
			}
		},
		// Read at the start: staff can leave the page before the answer.
		onMutate: () => opts.getOrganizationName?.(),
		onSuccess: (data, variables, organizationName) => {
			// A blocking dialog only for a staff note not yet read (the confirm dialog's
			// preview already showed it otherwise), carrying the membership with it.
			// A membership alone goes into the check-in toast instead.
			const outcome = classifyCheckInResponse(data);
			const viaDialog = !!ticketToCheckIn;
			const note = noteOrBannedWarning(outcome, {
				previewedNote: variables.preview?.note,
				previewedPerson: variables.preview?.person,
				organizationName
			});
			scanNotes.show(note);
			if (viaDialog && outcome.kind === 'checked_in') {
				// Scan-initiated check-ins toast through routeScanOutcome; the confirm
				// dialog path has no toast of its own, so only add one when it has news.
				// For a ticket of another person the news is who came in.
				const line = note ? null : checkInMembershipLine(outcome.result);
				const description = line ? { description: line } : {};
				if (outcome.result.day_member) {
					toast.success(memberSuccess(checkedInName(outcome.result)), description);
				} else if (line) {
					toast.success(m['eventTicketsAdmin.checkInSuccessGeneric'](), description);
				}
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
			if (isCheckInRefusal(err)) {
				if (ticketToCheckIn && dialogCode === variables.code) {
					if (err instanceof CheckInWindowError) {
						// The refused ticket's own dialog warns.
						checkInWindowWarning = err;
						// The warning replaces any older inline error from an earlier attempt.
						checkInDialogError = null;
						return;
					}
					// A question about the person replaces the dialog of the same ticket.
					closeCheckIn();
				}
				if (promptSlotTaken()) {
					// The refusal belongs to another ticket than the open prompt: a warning
					// there would let staff answer for the wrong ticket. Toast it instead.
					toast.error(checkInRefusalTitle(err));
					return;
				}
				memberReport = null;
				question.ask({ attempt: variables, error: err, successMessage: memberSuccess });
				return;
			}
			const message = err instanceof Error ? err.message : m['eventTicketsAdmin.checkInError']();
			// The dialog stays open on failure, so it shows the reason inline;
			// the toast still covers scan-initiated check-ins with no dialog.
			checkInDialogError = message;
			toast.error(message);
		}
	}));

	const memberSuccess = (name: string): string => m['memberScan.checkedInSuccess']({ name });

	/**
	 * Route a 200 to the surface that should show it. A `member` outcome means
	 * NOTHING was checked in — the report replaces the success toast rather than
	 * accompanying it, or staff would walk away believing someone was admitted.
	 */
	function routeScanOutcome(
		payload: unknown,
		successMessage: (name: string) => string,
		previewedNote?: string | null
	): void {
		const outcome = classifyCheckInResponse(payload);
		if (outcome.kind === 'member') {
			memberReport = outcome.report;
			return;
		}
		if (outcome.kind === 'checked_in') {
			// The staff-note dialog (if any) carries the membership; otherwise it
			// rides in the toast, a live region, so it is announced with the result.
			const line = scanNoteFrom(outcome.result, { previewedNote })
				? null
				: checkInMembershipLine(outcome.result);
			const size = groupSizeOf(outcome.result);
			const parts = [
				size != null ? m['groupTickets.checkIn.checkedInAll']({ count: size }) : null,
				line
			].filter((part): part is string => !!part);
			toast.success(successMessage(checkedInName(outcome.result)), {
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
			if (isCheckInRefusal(err)) {
				const stale = token !== lookupToken;
				if ((stale && showQRScanner) || promptSlotTaken()) {
					// A newer scan session (scanner reopened), an open question or a
					// ticket dialog owns the screen: do not replace it with this refusal.
					// Toast it instead.
					toast.error(checkInRefusalTitle(err));
					// The scanner logs this error, so it must not carry the person's name.
					if (err instanceof DayMemberCheckInError) {
						throw new ScanError(m['checkInWindow.description']());
					}
					throw new ScanError(checkInRefusalTitle(err), { cause: err });
				}
				// Not a scan failure: ask staff. Close the scanner like a success would
				// (when staff closed it meanwhile, nothing newer exists: still ask).
				if (!stale) closeScanner();
				question.ask({ attempt: { code }, error: err, successMessage });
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
	 * Ticket QRs carry a bare UUID we can preview via GET before confirming, and so
	 * does the own code of a person whose ticket somebody else bought (`guest:`).
	 * Series-pass and membership QRs have no preview endpoint, so they go straight
	 * to the check-in endpoint, which decides what (if anything) to burn.
	 */
	async function handleQRScan(code: string): Promise<void> {
		if (isMemberCode(code)) {
			return checkInByScan(normalizeMemberCode(code), memberSuccess);
		}

		if (isSeriesPassCode(code)) {
			return checkInByScan(code, (name) => m['eventTicketsAdmin.passCheckInSuccess']({ name }));
		}

		// No catch here: a failed lookup must reject. QrCameraScanner treats a
		// resolved onScan as a success ("Scan successful", camera left stopped); a
		// rejection makes it log the error, show its processing error and resume
		// the camera (#1305).
		const ownCode = isDayMemberCode(code);
		const lookupCode = ownCode ? normalizeDayMemberCode(code) : code;
		const token = ++lookupToken;
		const response = await fetchDoorTicket(target(), lookupCode);

		// The scanner was closed (or reopened for a newer lookup) meanwhile: drop it.
		if (token !== lookupToken) return;

		if (response.error || !response.data) {
			const reason = lookupFailureMessage(response.response?.status, response.error);
			// The scanner logs this error, and the body can repeat a person's code.
			const options = ownCode ? undefined : { cause: response.error };
			if (reason) throw new ScanError(reason, options);
			throw new Error('Ticket lookup failed', options);
		}

		openCheckIn(response.data, ownCode ? lookupCode : undefined);
		closeScanner();
	}

	/**
	 * Open the confirm dialog for a ticket. `code` is the person's own code when that
	 * was scanned: the check-in must send it, not the ticket id, because the backend
	 * records how the person came in.
	 */
	function openCheckIn(ticket: Parameters<typeof toCheckInTicket>[0], code?: string): void {
		lookupToken++;
		ticketToCheckIn = toCheckInTicket(ticket);
		dialogCode = code ?? ticketToCheckIn.id;
		checkInDialogError = null;
		checkInWindowWarning = null;
		showCheckInDialog = true;
	}

	/**
	 * Check in from a list row. The row of a ticket for another person lacks the ban
	 * and name flags, so its detail is loaded first. A late answer is dropped when
	 * staff moved on: it must not replace what is on the screen.
	 */
	async function openCheckInFromRow(row: Parameters<typeof toCheckInTicket>[0]): Promise<void> {
		if (!row.day_member || !row.id) return openCheckIn(row);
		if (rowLookupPending) return;
		rowLookupPending = true;
		const token = ++lookupToken;
		const response = await fetchDoorTicket(target(), row.id).catch(() => null);
		rowLookupPending = false;
		if (token !== lookupToken || showQRScanner || promptSlotTaken() || memberReport) return;
		if (otherDialogOpen()) return;
		if (!response?.data || response.error) {
			const reason = lookupFailureMessage(response?.response?.status, response?.error);
			toast.error(reason ?? m['eventTicketsAdmin.checkInError']());
			return;
		}
		openCheckIn(response.data);
	}

	function submitCheckIn(pricePaid?: string, submitOpts?: { force?: boolean }): void {
		if (ticketToCheckIn) {
			checkInTicketMutation.mutate({
				code: dialogCode,
				pricePaid,
				preview: { note: ticketToCheckIn.private_note, person: ticketToCheckIn.day_member },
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
			const response = await fetchDoorTicket(target(), ticketId);

			if (response.error || !response.data) {
				toast.error(m['eventTicketsAdmin.checkInError']());
				return;
			}

			// A pending PWYC ticket needs a price (a group ticket included: one price
			// for the whole group), so the dialog handles it. It also tells staff that
			// a late check-in for another person creates no membership.
			const person = response.data.day_member;
			if (needsPaymentConfirmation(response.data) || person?.state === 'expired') {
				memberReport = null;
				openCheckIn(response.data);
				return;
			}

			checkInTicketMutation.mutate(
				{ code: ticketId, ...(person ? { preview: { person } } : {}) },
				{
					onSuccess: (data) => {
						memberReport = null;
						routeScanOutcome(data, memberSuccess);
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
		/** The check-in window question, outside the confirm dialog. */
		get windowOverride() {
			const asked = question.window;
			return asked && { error: asked.error, code: asked.attempt.code };
		},
		get windowOverridePending() {
			return question.pending;
		},
		/** Staff confirmed: repeat the same check-in with `force`. */
		confirmWindowOverride: () => question.answer({ force: true }),
		cancelWindowOverride: question.cancel,
		/** The question about the person of the ticket: who it is, and what staff can do. */
		get personQuestion() {
			return question.person;
		},
		get personQuestionPending() {
			return question.pending;
		},
		get personQuestionError() {
			return question.failure;
		},
		confirmPerson: () => question.answer({ confirmPerson: true }),
		checkInWithoutMembership: () => question.answer({ withoutMembership: true }),
		cancelPersonQuestion: question.cancel,
		get scanNote() {
			return scanNotes.current;
		},
		dismissScanNote: scanNotes.dismiss,
		/** Call when the page is destroyed. */
		release: scanNotes.release,
		get memberReport() {
			return memberReport;
		},
		get pendingMemberTicketId() {
			return pendingMemberTicketId;
		},
		get rowLookupPending() {
			return rowLookupPending;
		},
		handleQRScan,
		openCheckIn,
		openCheckInFromRow,
		submitCheckIn,
		closeCheckIn,
		checkInMemberTicket,
		closeMemberReport
	};
}
