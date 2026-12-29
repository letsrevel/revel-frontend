/**
 * Event access warnings that need the organization or the clock (#1314, B3).
 * Pure functions: callers add the fix target and inject `now`.
 */
import * as m from '$lib/paraglide/messages.js';
import { parseWarningDate } from './event-schedule';
import type { AdminWarning } from './types';

export interface MembersOnlyUnreachableInput {
	event_type?: string | null;
	/** From the organization: can non-members ask to become members? */
	accept_membership_requests?: boolean | null;
	status?: string | null;
	start?: string | Date | null;
	end?: string | Date | null;
	/** Injected clock: epoch milliseconds or a `Date`. */
	now: number | Date;
}

/**
 * B3 (info): a members-only event in an organization that takes no membership
 * requests. Non-members get no next step. Skipped for cancelled and past events
 * (the end counts, or the start when there is no end).
 *
 * Out of scope on purpose: a members-only event in a private organization that
 * DOES accept requests is the A4 dead end, which A4 already reports.
 */
export function membersOnlyEventUnreachable(
	input: MembersOnlyUnreachableInput
): AdminWarning | null {
	if (input.event_type !== 'members-only' || input.accept_membership_requests) return null;
	if (input.status === 'cancelled') return null;
	const now = input.now instanceof Date ? input.now.getTime() : input.now;
	const last = parseWarningDate(input.end) ?? parseWarningDate(input.start);
	if (last !== null && last < now) return null;
	return {
		id: 'B3',
		level: 'info',
		title: () => m['adminWarnings.eventB3Title'](),
		message: () => m['adminWarnings.eventB3Message']()
	};
}

/** The unsaved change stops the sale of the live listings on `platform` (#1597). */
export function saleStopsWarning(platform: string): AdminWarning {
	return {
		id: 'sale-stop',
		level: 'warn',
		title: () => m['listings.saleStopTitle']({ platform }),
		message: () => m['listings.saleStopWarning']({ platform })
	};
}
