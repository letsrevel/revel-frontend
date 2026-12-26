import type { CheckInResponseSchema } from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';
import { staffViewDisplayName } from '$lib/utils/user-display';
import {
	bannedHolderMessage,
	warnBannedHolder
} from '$lib/components/tickets/banned-holder-warning';
import type { CheckInOutcome } from '$lib/utils/check-in-scan';
import { membershipCalloutFrom, type ScanMembershipCallout } from './scan-membership';

/**
 * What a successful check-in tells door staff in a blocking dialog: a private
 * staff note they have not read yet, with the membership standing alongside it.
 */
export interface ScanNote {
	name: string;
	/** The private staff note. */
	body: string;
	membership: ScanMembershipCallout | null;
	/** Set when the person is banned: the lasting warning, repeated after the dialog closes. */
	bannedWarning: string | null;
}

interface ScanNoteOptions {
	/**
	 * The note the pre-confirm dialog already displayed. When the check-in returns
	 * the same text it is not shown a second time; the membership block still is,
	 * because the preview cannot carry it.
	 */
	previewedNote?: string | null;
	/** Named in the banned warning. */
	organizationName?: string | null;
}

/** The banned warning of a check-in result, or null when the person is not banned. */
function bannedCheckInWarning(
	result: CheckInResponseSchema,
	organizationName: string | null | undefined
): string | null {
	return result.holder_banned ? bannedHolderMessage('checkIn', organizationName) : null;
}

/**
 * The blocking-dialog content of a check-in result: null unless there is a staff
 * note to show (and the pre-confirm preview did not already show it). A
 * membership alone is NOT dialog-worthy; see {@link checkInMembershipLine}.
 */
export function scanNoteFrom(
	result: CheckInResponseSchema,
	options: ScanNoteOptions = {}
): ScanNote | null {
	const note = result.private_note?.trim() || null;
	const alreadyShown = !!note && note === options.previewedNote?.trim();
	if (!note || alreadyShown) return null;
	return {
		name: staffViewDisplayName(result.user, m['memberVerify.unknownMember']()),
		body: note,
		membership: membershipCalloutFrom(result.membership),
		bannedWarning: bannedCheckInWarning(result, options.organizationName)
	};
}

/**
 * The note dialog content of a scan outcome. Without a note, a banned person's
 * lasting warning is raised here; with one, the dialog shows the warning and
 * `warnFromNote` repeats it after the close.
 */
export function noteOrBannedWarning(
	outcome: CheckInOutcome,
	options: ScanNoteOptions
): ScanNote | null {
	if (outcome.kind !== 'checked_in') return null;
	const note = scanNoteFrom(outcome.result, options);
	const warning = bannedCheckInWarning(outcome.result, options.organizationName);
	if (!note && warning) warnBannedHolder(warning, staffViewDisplayName(outcome.result.user));
	return note;
}

/** The banned warning of a note dialog that closes, or that a new result replaces. */
export function warnFromNote(note: ScanNote | null): void {
	if (note?.bannedWarning) warnBannedHolder(note.bannedWarning, note.name);
}

/** The membership line for the non-blocking check-in toast ("Day member, valid until ..."), or null. */
export function checkInMembershipLine(result: CheckInResponseSchema): string | null {
	return membershipCalloutFrom(result.membership)?.body ?? null;
}
