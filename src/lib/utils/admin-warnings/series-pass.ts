/**
 * Series pass warning rules (#1314, A3, E1-E4). Pure functions: each returns an
 * `AdminWarning`, or `null` when the setting is fine. Callers add the fix
 * target and the action, and inject `now`.
 *
 * Inputs fit the saved pass (strings from the API) and the live form (strings
 * from inputs), so every number is parsed defensively. Every rule returns
 * `null` when the pass is inactive or when all covered events are past.
 */
import * as m from '$lib/paraglide/messages.js';
import { parseWarningDate } from './event-schedule';
import type { AdminWarning } from './types';
import { isOrgRestricted } from './org';
import { tierRuleStricterThanPass } from '$lib/components/series-passes/admin/pass-purchase-rules';

/** One event linked to the pass. Only `start` is required; the other fields feed E5-E7. */
export interface PassCoveredEvent {
	start: string | Date | null | undefined;
	/** Event status. `cancelled` never counts as remaining. */
	status?: string | null;
	/** Event id (E6 builds its warning id from these). */
	event_id?: string | null;
	/** Event visibility (E6). */
	visibility?: string | null;
	/** Event type (E7). */
	event_type?: string | null;
	/** Tier `purchasable_by` (E7). */
	tier_purchasable_by?: string | null;
}

export interface SeriesPassRuleInput {
	/** `undefined` or `null` counts as active (the API default). */
	is_active?: boolean | null;
	/** One entry per link. Counts (outOfScope, E4a) use all links; "remaining" skips cancelled ones. */
	coveredEvents: ReadonlyArray<PassCoveredEvent>;
	/** Injected clock: epoch milliseconds or a `Date`. */
	now: number | Date;
}

export interface PassVisibilityInput extends SeriesPassRuleInput {
	organizationVisibility: string | null | undefined;
	visibility: string | null | undefined;
}

export interface PassScheduleInput extends SeriesPassRuleInput {
	sales_start_at?: string | Date | null;
	sales_end_at?: string | Date | null;
}

export interface PassOnlinePaymentInput extends SeriesPassRuleInput {
	payment_method: string | null | undefined;
	organizationStripeConnected: boolean;
}

export interface PassDiscountInput extends SeriesPassRuleInput {
	price: string | number | null | undefined;
	pro_rata_discount: string | number | null | undefined;
}

export interface PassTierPrice {
	price: string | number | null | undefined;
	currency: string | null | undefined;
}

export interface PassPriceVsTiersInput extends SeriesPassRuleInput {
	price: string | number | null | undefined;
	currency: string | null | undefined;
	/** One entry per resolved selection; `null` means the tier is not loaded yet. */
	selectedTiers: ReadonlyArray<PassTierPrice | null | undefined>;
}

/** Money in integer cents, so sums and comparisons have no binary float rounding. */
function toCents(value: string | number | null | undefined): number {
	return Math.round(toNumber(value) * 100);
}

function toNumber(value: string | number | null | undefined): number {
	if (typeof value === 'number') return value;
	const parsed = parseFloat((value ?? '').toString().trim().replace(',', '.'));
	return Number.isNaN(parsed) ? 0 : parsed;
}

function nowMs(now: number | Date): number {
	return now instanceof Date ? now.getTime() : now;
}

/** Start times (ms) after `now`, latest first, over the given links. */
function startsAfterNow(events: ReadonlyArray<PassCoveredEvent>, now: number): number[] {
	const times: number[] = [];
	for (const event of events) {
		const time = parseWarningDate(event.start);
		if (time !== null && time > now) times.push(time);
	}
	return times.sort((a, b) => b - a);
}

/**
 * Links that still count for the sales gate: start after `now` and not
 * cancelled (the backend never counts a cancelled event as remaining).
 */
function remainingEvents(input: SeriesPassRuleInput): PassCoveredEvent[] {
	const now = nowMs(input.now);
	return input.coveredEvents.filter((event) => {
		const time = parseWarningDate(event.start);
		return time !== null && time > now && event.status !== 'cancelled';
	});
}

/** Start times (ms) of the remaining events, latest first. */
function upcomingStarts(input: SeriesPassRuleInput): number[] {
	return startsAfterNow(remainingEvents(input), nowMs(input.now));
}

/**
 * The pass is out of scope when it is inactive, or when it covers events and
 * all of them are past. A pass with no covered event is still in scope. Uses
 * ALL links, cancelled ones included.
 */
function outOfScope(input: SeriesPassRuleInput): boolean {
	if (input.is_active === false) return true;
	if (input.coveredEvents.length === 0) return false;
	return startsAfterNow(input.coveredEvents, nowMs(input.now)).length === 0 && allPast(input);
}

function allPast(input: SeriesPassRuleInput): boolean {
	const now = nowMs(input.now);
	return input.coveredEvents.every((event) => {
		const time = parseWarningDate(event.start);
		return time !== null && time <= now;
	});
}

/** A3: public or unlisted pass in an organization that outsiders cannot see. */
export function passVisibleInRestrictedOrg(input: PassVisibilityInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	if (!isOrgRestricted(input.organizationVisibility)) return null;
	if (input.visibility !== 'public' && input.visibility !== 'unlisted') return null;
	return {
		id: 'A3',
		level: 'warn',
		title: () => m['adminWarnings.seriesPassA3Title'](),
		message: () => m['adminWarnings.seriesPassA3Message']()
	};
}

/** E1a: sales end on or before the sales start. */
export function passSalesEndBeforeStart(input: PassScheduleInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	const start = parseWarningDate(input.sales_start_at);
	const end = parseWarningDate(input.sales_end_at);
	if (start === null || end === null || end > start) return null;
	return {
		id: 'E1-order',
		level: 'warn',
		title: () => m['adminWarnings.seriesPassE1OrderTitle'](),
		message: () => m['adminWarnings.seriesPassE1OrderMessage']()
	};
}

/**
 * E1b: sales open after the second-to-last upcoming covered event starts, so
 * fewer than two covered events remain. Needs two upcoming events (E2 covers fewer).
 */
export function passSalesStartTooLate(input: PassScheduleInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	const start = parseWarningDate(input.sales_start_at);
	if (start === null) return null;
	const upcoming = upcomingStarts(input);
	if (upcoming.length < 2) return null;
	if (!(start > upcoming[1])) return null;
	return {
		id: 'E1-late',
		level: 'warn',
		title: () => m['adminWarnings.seriesPassE1LateTitle'](),
		message: () => m['adminWarnings.seriesPassE1LateMessage']()
	};
}

/** E2: fewer than two covered events are still to come (upcoming and not cancelled). */
export function passFewUpcomingEvents(input: SeriesPassRuleInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	if (upcomingStarts(input).length >= 2) return null;
	return {
		id: 'E2',
		level: 'warn',
		title: () => m['adminWarnings.seriesPassE2Title'](),
		message: () => m['adminWarnings.seriesPassE2Message']()
	};
}

/** E3: online payment, but the organization cannot receive online payments. */
export function passOnlineWithoutStripe(input: PassOnlinePaymentInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	if (input.payment_method !== 'online' || input.organizationStripeConnected) return null;
	return {
		id: 'E3',
		level: 'warn',
		title: () => m['adminWarnings.seriesPassE3Title'](),
		message: () => m['adminWarnings.seriesPassE3Message']()
	};
}

/** E4a: the pro-rata discount takes the whole price off once two events remain. */
export function passDiscountCoversPrice(input: PassDiscountInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	const price = toCents(input.price);
	const discount = toCents(input.pro_rata_discount);
	const covered = input.coveredEvents.length;
	if (!(price > 0) || !(discount > 0) || covered < 3) return null;
	if (discount * (covered - 2) < price) return null;
	return {
		id: 'E4a',
		level: 'info',
		title: () => m['adminWarnings.seriesPassE4aTitle'](),
		message: () => m['adminWarnings.seriesPassE4aMessage']()
	};
}

/**
 * E4b (create mode): the pass costs more than the tickets it replaces. Needs
 * two resolved selections in the pass currency.
 */
export function passPriceAboveTiersSum(input: PassPriceVsTiersInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	const tiers = input.selectedTiers;
	if (tiers.length < 2) return null;
	const currency = (input.currency ?? '').toUpperCase();
	let sum = 0;
	for (const tier of tiers) {
		if (!tier || (tier.currency ?? '').toUpperCase() !== currency) return null;
		sum += toCents(tier.price);
	}
	if (!(toCents(input.price) > sum)) return null;
	return {
		id: 'E4b',
		level: 'info',
		title: () => m['adminWarnings.seriesPassE4bTitle'](),
		message: () => m['adminWarnings.seriesPassE4bMessage']()
	};
}

export interface PassPurchasableByInput extends SeriesPassRuleInput {
	/** Who can buy the pass: public, members, non_members, invited, invited_and_members. */
	purchasable_by: string | null | undefined;
}

/**
 * E5 (warn): a covered event that is still to come is not open (draft or
 * closed), so buyers are refused. Owner and staff test purchases still go
 * through. Needs two remaining events: with fewer, E2 already explains it.
 */
export function passCoveredEventNotOpen(input: SeriesPassRuleInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	const remaining = remainingEvents(input);
	if (remaining.length < 2) return null;
	if (!remaining.some((e) => typeof e.status === 'string' && e.status !== 'open')) return null;
	return {
		id: 'E5',
		level: 'warn',
		title: () => m['adminWarnings.seriesPassE5Title'](),
		message: () => m['adminWarnings.seriesPassE5Message']()
	};
}

/**
 * E6 (info): a remaining covered event is hidden from buyers. Private and
 * staff-only events are hidden from every buyer; members-only events are hidden
 * from non-members, who can buy a public or non_members pass. The id lists the
 * event ids, so a newly hidden link is not pre-dismissed.
 */
export function passCoversHiddenEvent(input: PassPurchasableByInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	const wide = input.purchasable_by === 'public' || input.purchasable_by === 'non_members';
	const hidden = remainingEvents(input).filter(
		(e) =>
			e.visibility === 'private' ||
			e.visibility === 'staff-only' ||
			(e.visibility === 'members-only' && wide)
	);
	if (hidden.length === 0) return null;
	const ids = hidden
		.map((e) => e.event_id ?? '')
		.sort()
		.join('-');
	return {
		id: `E6-${ids}`,
		level: 'info',
		title: () => m['adminWarnings.seriesPassE6Title'](),
		message: () => m['adminWarnings.seriesPassE6Message']()
	};
}

/**
 * E7 (info, legacy rows): a link whose event is not public, or whose tier is
 * stricter than the pass. The backend refuses such new links (purchase_rules.py),
 * so only old rows show it. Like E5 and E6 it scans the remaining events only
 * (past and cancelled links are silent). Known false negative: the link data has no
 * `restricted_to_membership_tiers`, so a tier that is stricter only because of a
 * membership-tier restriction is not detected (passed as `false` below).
 */
export function passLinkSkipsAccessChecks(input: PassPurchasableByInput): AdminWarning | null {
	if (outOfScope(input)) return null;
	const passRule = input.purchasable_by;
	const legacy = remainingEvents(input).some(
		(e) =>
			(typeof e.event_type === 'string' && e.event_type !== 'public') ||
			(typeof passRule === 'string' &&
				typeof e.tier_purchasable_by === 'string' &&
				tierRuleStricterThanPass(e.tier_purchasable_by, passRule, false))
	);
	if (!legacy) return null;
	return {
		id: 'E7',
		level: 'info',
		title: () => m['adminWarnings.seriesPassE7Title'](),
		message: () => m['adminWarnings.seriesPassE7Message']()
	};
}
