import * as m from '$lib/paraglide/messages.js';
import type { CheckInWindowCode, CheckInWindowErrorSchema } from '$lib/api/generated/types.gen';
import { formatDateTime } from '$lib/utils/date';

/**
 * A check-in refused because "now" is outside the check-in window (400 with a
 * `code`). Staff may override it ("check in anyway"). `silent` keeps the global
 * mutation onError in +layout.svelte from adding a generic toast.
 */
export class CheckInWindowError extends Error {
	readonly code: CheckInWindowCode;
	readonly opensAt: string;
	readonly closesAt: string;
	readonly tierName: string | null;
	readonly status: number;
	readonly silent = true as const;
	/** The event's IANA timezone, so the window reads in event-local time; undefined = viewer's zone. */
	readonly timeZone: string | undefined;

	constructor(body: CheckInWindowErrorSchema, status = 400, timeZone?: string) {
		super(body.detail);
		this.name = 'CheckInWindowError';
		this.code = body.code;
		this.opensAt = body.opens_at;
		this.closesAt = body.closes_at;
		this.tierName = body.tier_name ?? null;
		this.status = status;
		this.timeZone = timeZone || undefined;
	}
}

/** Title: "Check-in is not open yet" / "Check-in has closed". */
export function checkInWindowTitle(error: Pick<CheckInWindowError, 'code'>): string {
	return error.code === 'check_in_not_open'
		? m['checkInDialog.notOpenTitle']()
		: m['checkInDialog.closedTitle']();
}

/**
 * "Check-in opens {opens} and closes {closes}", in the event's timezone when the
 * error carries one (the formatter appends the zone abbreviation).
 */
export function checkInWindowText(
	error: Pick<CheckInWindowError, 'opensAt' | 'closesAt'> & { timeZone?: string }
): string {
	return m['checkInDialog.windowText']({
		opens: formatDateTime(error.opensAt, error.timeZone),
		closes: formatDateTime(error.closesAt, error.timeZone)
	});
}
