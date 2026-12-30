/**
 * A checkout refused because of a person (#1611). Only a known `code` counts:
 * the same statuses carry other bodies, and an unknown code is a normal failure.
 * A validation answer (422) has no code: its `loc` names the ticket.
 */
import { apiErrorText, apiPersonErrors } from '$lib/day-member/person';
import { validationErrors } from '$lib/day-member/wire';
import type { CheckoutGroupSchema } from '$lib/api/generated/types.gen';
import { extractApiErrorDetail } from '$lib/utils/api-error-detail';
import type { RefusedPlace } from '../tickets/cart-persons';

export interface DayMemberRefusal {
	code: string;
	detail?: unknown;
	tier_id?: string | null;
	index?: number | null;
	/** Set for a 422 only. */
	places?: RefusedPlace[];
}

const VALIDATION_CODE = 'validation';

/** The number after `key` in a Django Ninja `loc`. */
function numberAfter(loc: unknown[], key: string): number | null {
	const at = loc.indexOf(key);
	const value = at < 0 ? null : loc[at + 1];
	return typeof value === 'number' ? value : null;
}

/**
 * The refusal of a 422 that names a person's fields, else `null`. `items` are
 * those that were sent: `loc` gives their index.
 */
export function personValidationRefusal(
	body: unknown,
	items: readonly CheckoutGroupSchema[]
): DayMemberRefusedError | null {
	const detail = (body as { detail?: unknown } | null | undefined)?.detail;
	const byPlace = new Map<string, { tier_id: string; index: number; detail: unknown[] }>();
	for (const item of Array.isArray(detail) ? detail : []) {
		const loc = (item as { loc?: unknown } | null)?.loc;
		if (!Array.isArray(loc) || !loc.includes('day_member')) continue;
		const itemIndex = numberAfter(loc, 'items');
		const index = numberAfter(loc, 'tickets');
		const tier_id = itemIndex === null ? undefined : items[itemIndex]?.tier_id;
		if (!tier_id || index === null) continue;
		const key = `${itemIndex}/${index}`;
		const place = byPlace.get(key) ?? { tier_id, index, detail: [] };
		place.detail.push(item);
		byPlace.set(key, place);
	}
	const places = [...byPlace.values()]
		.map(({ detail, ...place }) => ({ ...place, errors: validationErrors({ detail }) }))
		// `form` alone: the loc names no field that the sheet has.
		.filter((place) => !place.errors.form);
	if (places.length === 0) return null;
	return new DayMemberRefusedError({
		code: VALIDATION_CODE,
		detail: extractApiErrorDetail(body),
		places
	});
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
