import * as m from '$lib/paraglide/messages.js';
import { toDateTimeLocal } from '$lib/utils/datetime';
import { splitMinutes } from './check-in-offset';

/**
 * The event's check-in lead time (backend #1996): check-in opens
 * `check_in_lead_minutes` before the start, unless `check_in_starts_at` is set.
 *
 * The lead is ELAPSED time, so the maths here runs on instants. The tier offsets
 * in `check-in-offset.ts` follow the local clock instead.
 */

/** Backend default, also used while the lead is unknown. */
export const DEFAULT_CHECK_IN_LEAD_MINUTES = 60;

/** The times the select offers, in minutes before the start. */
export const CHECK_IN_LEAD_PRESETS: readonly number[] = [0, 15, 30, 60, 120, 180, 360, 720, 1440];

/**
 * "1 day 2 hours before event start" for signed minutes from the start. `inHours`
 * keeps whole days in hours: "24 hours", not "1 day".
 */
export function relativeToStartLabel(offsetMinutes: number, inHours = false): string {
	if (offsetMinutes === 0) return m['tierCheckIn.atStart']();
	const split = splitMinutes(offsetMinutes);
	const days = inHours ? 0 : split.days;
	const hours = inHours ? split.days * 24 + split.hours : split.hours;
	const parts: string[] = [];
	if (days) parts.push(m['tierCheckIn.days']({ count: days }));
	if (hours) parts.push(m['tierCheckIn.hours']({ count: hours }));
	if (split.minutes) parts.push(m['tierCheckIn.minutes']({ count: split.minutes }));
	const duration = parts.join(' ');
	return offsetMinutes < 0
		? m['tierCheckIn.before']({ duration })
		: m['tierCheckIn.after']({ duration });
}

/** "1 hour 30 minutes before event start" for a lead of 90. */
export function checkInLeadLabel(leadMinutes: number): string {
	return relativeToStartLabel(-leadMinutes, true);
}

/** The select options, with a stored value outside the presets added in its place. */
export function checkInLeadOptions(leadMinutes: number): { value: number; label: string }[] {
	const values = CHECK_IN_LEAD_PRESETS.includes(leadMinutes)
		? [...CHECK_IN_LEAD_PRESETS]
		: [...CHECK_IN_LEAD_PRESETS, leadMinutes].sort((a, b) => a - b);
	return values.map((value) => {
		const label = checkInLeadLabel(value);
		return {
			value,
			label:
				value === DEFAULT_CHECK_IN_LEAD_MINUTES ? m['checkInLead.defaultOption']({ label }) : label
		};
	});
}

/** The fields that decide when check-in opens, as form values or API values. */
export interface CheckInOpeningInput {
	start?: string | null;
	check_in_starts_at?: string | null;
	check_in_lead_minutes?: number | null;
}

/** The opening time as an instant: the exact time, else the start minus the lead. */
export function resolveCheckInOpening(input: CheckInOpeningInput): Date | null {
	const exact = input.check_in_starts_at ? new Date(input.check_in_starts_at) : null;
	if (exact && !Number.isNaN(exact.getTime())) return exact;
	if (!input.start) return null;
	const start = new Date(input.start).getTime();
	if (Number.isNaN(start)) return null;
	const lead = input.check_in_lead_minutes ?? DEFAULT_CHECK_IN_LEAD_MINUTES;
	return new Date(start - lead * 60_000);
}

/** The same opening as a `datetime-local` value; '' while the start is unknown. */
export function resolveCheckInOpeningLocal(input: CheckInOpeningInput): string {
	const opening = resolveCheckInOpening(input);
	return opening ? toDateTimeLocal(opening.toISOString()) || '' : '';
}
