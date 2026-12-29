/**
 * A checkout refused because of a person (#1611). Only a known `code` counts:
 * the same statuses carry other bodies, and an unknown code is a normal failure.
 */
import { apiErrorText, apiPersonErrors } from '$lib/day-member/person';

export interface DayMemberRefusal {
	code: string;
	detail?: unknown;
	tier_id?: string | null;
	index?: number | null;
}

export function isDayMemberRefusal(value: unknown): value is DayMemberRefusal {
	return (
		typeof value === 'object' &&
		value !== null &&
		'code' in value &&
		apiPersonErrors(value.code) !== null
	);
}

/** The sheet shows it, so the controllers give no toast. The message is for the sheet. */
export class DayMemberRefusedError extends Error {
	readonly refusal: DayMemberRefusal;

	constructor(refusal: DayMemberRefusal) {
		const detail = typeof refusal.detail === 'string' ? refusal.detail : '';
		super(detail || (apiErrorText(refusal.code) ?? ''));
		this.name = 'DayMemberRefusedError';
		this.refusal = refusal;
	}
}

/** True when the tier data of the page is out of date. */
export function needsTierReload(refusal: DayMemberRefusal, general: boolean): boolean {
	return (
		refusal.code === 'day_member_not_allowed' || (general && refusal.code === 'day_member_required')
	);
}
