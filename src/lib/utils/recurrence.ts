import type {
	BoundaryKind,
	RecurrenceDescriptor,
	Weekday,
	WeekdayOrdinal
} from '$lib/types/recurrence';
import { formatDateLongMonth, getDateLocale } from './date';
import * as m from '$lib/paraglide/messages.js';

// --- weekday labels --------------------------------------------------------

// 2024-01-01 is a Monday, so day offset n (0 = Monday) maps straight onto the
// weekday numbering used by the recurrence rule. UTC keeps the name independent
// of the viewer's timezone.
export function weekdayLabel(n: number, style: 'short' | 'long' = 'long'): string {
	if (!Number.isInteger(n) || n < 0 || n > 6) {
		throw new RangeError(`weekdayLabel expects 0..6, got ${n}`);
	}
	return new Intl.DateTimeFormat(getDateLocale(), { weekday: style, timeZone: 'UTC' }).format(
		new Date(Date.UTC(2024, 0, 1 + n))
	);
}

// --- formatRecurrence ------------------------------------------------------

export interface FormatRecurrenceOptions {
	locale?: string;
	includeBoundary?: boolean;
}

// Returns a human-readable summary in the active UI language, e.g. (en)
//   "Every Monday"
//   "Every 2 weeks on Tuesday and Thursday"
//   "Every month on day 15"
//   "Every month on the second Tuesday"
//   "Every day" / "Every 3 days"
//   "… until December 31, 2026" / "… for 12 occurrences"
//
// Cadence text comes from paraglide messages, weekday names and the weekday
// list from Intl (`getDateLocale()`), and the boundary DATE from
// `formatDateLongMonth`. The boundary suffix is appended when `includeBoundary`
// (default true) and the rule has one. The `locale` option is unused and kept
// only for call-site compatibility.
export function formatRecurrence(
	rule: RecurrenceDescriptor,
	options: FormatRecurrenceOptions = {}
): string {
	const { includeBoundary = true } = options;
	const head = formatCadence(rule);
	if (!includeBoundary) return head;
	const boundary = formatBoundary(rule);
	return boundary ? `${head} ${boundary}` : head;
}

function formatCadence(rule: RecurrenceDescriptor): string {
	const interval = Math.max(1, rule.interval ?? 1);
	switch (rule.frequency) {
		case 'daily':
			return m['recurrence.everyDay']({ count: interval });
		case 'weekly':
			return formatWeekly(rule, interval);
		case 'monthly':
			return formatMonthly(rule, interval);
		case 'yearly':
			return m['recurrence.everyYear']({ count: interval });
		default: {
			// Exhaustive — satisfies the strict-check narrowing.
			const _never: never = rule.frequency;
			return _never;
		}
	}
}

function formatWeekly(rule: RecurrenceDescriptor, interval: number): string {
	const sortedDays = normaliseWeekdays(rule.weekdays);
	if (sortedDays.length === 0) return m['recurrence.everyWeek']({ count: interval });
	const days = humanList(sortedDays.map((d) => weekdayLabel(d)));
	return m['recurrence.weeklyOn']({ count: interval, days });
}

function formatMonthly(rule: RecurrenceDescriptor, interval: number): string {
	const fallback = () => m['recurrence.everyMonth']({ count: interval });
	const type = rule.monthly_type ?? 'day';
	if (type === 'day') {
		const dom = rule.day_of_month;
		if (!dom || dom < 1 || dom > 31) return fallback();
		return m['recurrence.monthlyOnDay']({ count: interval, day: dom });
	}
	// weekday mode
	const nth = rule.nth_weekday;
	const wd = rule.weekday;
	if (nth == null || wd == null || wd < 0 || wd > 6 || !isValidOrdinal(nth)) return fallback();
	// `wd` lets gendered languages (it, pt) pick the article and ordinal.
	const params = { count: interval, weekday: weekdayLabel(wd), wd: String(wd) };
	switch (nth) {
		case 1:
			return m['recurrence.monthlyNth1'](params);
		case 2:
			return m['recurrence.monthlyNth2'](params);
		case 3:
			return m['recurrence.monthlyNth3'](params);
		case 4:
			return m['recurrence.monthlyNth4'](params);
		case -1:
			return m['recurrence.monthlyNthLast'](params);
	}
}

function formatBoundary(rule: RecurrenceDescriptor): string {
	if (rule.count != null && rule.count > 0) {
		return m['recurrence.boundaryCount']({ count: rule.count });
	}
	if (rule.until) {
		const d = new Date(rule.until);
		if (!Number.isNaN(d.getTime())) {
			return m['recurrence.boundaryUntil']({ date: formatDateLongMonth(rule.until) });
		}
	}
	return '';
}

// --- helpers ---------------------------------------------------------------

function isValidOrdinal(n: number): n is WeekdayOrdinal {
	return n === -1 || n === 1 || n === 2 || n === 3 || n === 4;
}

function normaliseWeekdays(weekdays: readonly number[] | null | undefined): Weekday[] {
	if (!weekdays || weekdays.length === 0) return [];
	const seen = new Set<Weekday>();
	for (const w of weekdays) {
		if (Number.isInteger(w) && w >= 0 && w <= 6) seen.add(w as Weekday);
	}
	return [...seen].sort((a, b) => a - b);
}

function humanList(parts: string[]): string {
	return new Intl.ListFormat(getDateLocale(), { type: 'conjunction' }).format(parts);
}

// --- parseExdates ----------------------------------------------------------

// `exdates` arrives as ISO 8601 UTC strings. Invalid entries are silently
// filtered; callers should not trust the generated type alone because the
// backend's contract only guarantees the array shape.
export function parseExdates(exdates: readonly string[] | null | undefined): Date[] {
	if (!exdates || exdates.length === 0) return [];
	const out: Date[] = [];
	for (const s of exdates) {
		if (typeof s !== 'string') continue;
		const d = new Date(s);
		if (!Number.isNaN(d.getTime())) out.push(d);
	}
	// Chronological order — exdates are semantically a set of instants.
	return out.sort((a, b) => a.getTime() - b.getTime());
}

// --- generation window ------------------------------------------------------

// How far ahead a series materializes events, in weeks. The wizard and the edit
// dialog both expose this field; the bounds live here so the two copies can't
// drift apart (they already had the same clamp inlined twice — see #924).
export const GENERATION_WINDOW_MIN = 1;
export const GENERATION_WINDOW_MAX = 52;

// --- mutual-exclusion guard ------------------------------------------------

export interface BoundaryGuardInput {
	kind?: BoundaryKind;
	until?: string | null;
	count?: number | null;
}

export interface BoundaryGuardResult {
	ok: boolean;
	reason?: 'both_set' | 'count_invalid' | 'until_invalid';
}

// Mirrors the backend constraint that `until` and `count` are mutually
// exclusive. UI should block submit until this returns `{ ok: true }`.
export function mutualExclusionGuard(input: BoundaryGuardInput): BoundaryGuardResult {
	const hasUntil = typeof input.until === 'string' && input.until.length > 0;
	const hasCount = typeof input.count === 'number' && input.count > 0;
	if (hasUntil && hasCount) return { ok: false, reason: 'both_set' };
	if (input.count != null && (!Number.isFinite(input.count) || input.count < 1)) {
		return { ok: false, reason: 'count_invalid' };
	}
	if (hasUntil && Number.isNaN(new Date(input.until as string).getTime())) {
		return { ok: false, reason: 'until_invalid' };
	}
	return { ok: true };
}

// --- boundary kind inference ----------------------------------------------

export function inferBoundaryKind(rule: RecurrenceDescriptor): BoundaryKind {
	if (rule.count != null && rule.count > 0) return 'count';
	if (rule.until) return 'until';
	return 'none';
}
