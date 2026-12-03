import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '$lib/paraglide/runtime.js';
import {
	formatRecurrence,
	inferBoundaryKind,
	mutualExclusionGuard,
	parseExdates,
	weekdayLabel
} from './recurrence';
import type { RecurrenceDescriptor } from '$lib/types/recurrence';

// The boundary date is shown in the host time zone, so build the instant from a
// local date: it is 31 December in every zone the suite can run in.
const LOCAL_DEC_31 = new Date(2026, 11, 31, 12).toISOString();

const base = (overrides: Partial<RecurrenceDescriptor> = {}): RecurrenceDescriptor => ({
	frequency: 'weekly',
	interval: 1,
	weekdays: [0],
	...overrides
});

describe('weekdayLabel', () => {
	it('returns long English labels by default', () => {
		expect(weekdayLabel(0)).toBe('Monday');
		expect(weekdayLabel(6)).toBe('Sunday');
	});

	it('returns short labels when requested', () => {
		expect(weekdayLabel(2, 'short')).toBe('Wed');
	});

	it('throws on out-of-range input', () => {
		expect(() => weekdayLabel(-1)).toThrow(RangeError);
		expect(() => weekdayLabel(7)).toThrow(RangeError);
		expect(() => weekdayLabel(1.5)).toThrow(RangeError);
	});
});

describe('formatRecurrence — daily', () => {
	it('interval 1 → "Every day"', () => {
		expect(formatRecurrence(base({ frequency: 'daily', weekdays: null }))).toBe('Every day');
	});

	it('interval 3 → "Every 3 days"', () => {
		expect(formatRecurrence(base({ frequency: 'daily', interval: 3, weekdays: null }))).toBe(
			'Every 3 days'
		);
	});
});

describe('formatRecurrence — weekly', () => {
	it('single weekday, interval 1 → "Every Monday"', () => {
		expect(formatRecurrence(base({ weekdays: [0] }))).toBe('Every Monday');
	});

	it('two weekdays, interval 1 → "Every Monday and Wednesday"', () => {
		expect(formatRecurrence(base({ weekdays: [0, 2] }))).toBe('Every Monday and Wednesday');
	});

	it('three weekdays uses Oxford-style list', () => {
		expect(formatRecurrence(base({ weekdays: [0, 2, 4] }))).toBe(
			'Every Monday, Wednesday, and Friday'
		);
	});

	it('weekdays come out sorted even if input is not', () => {
		expect(formatRecurrence(base({ weekdays: [4, 0, 2] }))).toBe(
			'Every Monday, Wednesday, and Friday'
		);
	});

	it('interval 2 → "Every 2 weeks on …"', () => {
		expect(formatRecurrence(base({ interval: 2, weekdays: [1, 3] }))).toBe(
			'Every 2 weeks on Tuesday and Thursday'
		);
	});

	it('empty weekdays, interval 1 falls back to "Every week"', () => {
		expect(formatRecurrence(base({ weekdays: [] }))).toBe('Every week');
	});

	it('empty weekdays, interval 4 falls back to "Every 4 weeks"', () => {
		expect(formatRecurrence(base({ interval: 4, weekdays: [] }))).toBe('Every 4 weeks');
	});

	it('deduplicates weekdays', () => {
		expect(formatRecurrence(base({ weekdays: [0, 0, 0, 2] }))).toBe('Every Monday and Wednesday');
	});
});

describe('formatRecurrence — monthly (day of month)', () => {
	it('interval 1 → "Every month on day 1"', () => {
		expect(
			formatRecurrence(base({ frequency: 'monthly', monthly_type: 'day', day_of_month: 1 }))
		).toBe('Every month on day 1');
	});

	it('interval 2 → "Every 2 months on day 15"', () => {
		expect(
			formatRecurrence(
				base({ frequency: 'monthly', monthly_type: 'day', day_of_month: 15, interval: 2 })
			)
		).toBe('Every 2 months on day 15');
	});

	it('invalid day_of_month falls back to "Every month"', () => {
		expect(
			formatRecurrence(base({ frequency: 'monthly', monthly_type: 'day', day_of_month: 32 }))
		).toBe('Every month');
	});
});

describe('formatRecurrence — monthly (nth weekday)', () => {
	const nthRule = (nth: number, weekday: number | null, interval = 1) =>
		base({
			frequency: 'monthly',
			monthly_type: 'weekday',
			nth_weekday: nth as 1,
			weekday: weekday as 0,
			interval
		});

	it.each([
		[1, 'first'],
		[2, 'second'],
		[3, 'third'],
		[4, 'fourth'],
		[-1, 'last']
	])('nth %i → "%s"', (nth, word) => {
		expect(formatRecurrence(nthRule(nth, 1))).toBe(`Every month on the ${word} Tuesday`);
	});

	it('interval 3 → "Every 3 months on the first Monday"', () => {
		expect(formatRecurrence(nthRule(1, 0, 3))).toBe('Every 3 months on the first Monday');
	});

	it('missing weekday falls back', () => {
		expect(formatRecurrence(nthRule(1, null))).toBe('Every month');
	});
});

describe('formatRecurrence — yearly', () => {
	it('interval 1 → "Every year"', () => {
		expect(formatRecurrence(base({ frequency: 'yearly', weekdays: null }))).toBe('Every year');
	});

	it('interval 5 → "Every 5 years"', () => {
		expect(formatRecurrence(base({ frequency: 'yearly', interval: 5, weekdays: null }))).toBe(
			'Every 5 years'
		);
	});
});

describe('formatRecurrence — boundary suffix', () => {
	it('appends count boundary', () => {
		expect(formatRecurrence(base({ weekdays: [0], count: 12 }))).toBe(
			'Every Monday for 12 occurrences'
		);
	});

	it('singular count', () => {
		expect(formatRecurrence(base({ weekdays: [0], count: 1 }))).toBe(
			'Every Monday for 1 occurrence'
		);
	});

	it('appends until boundary with locale-formatted date', () => {
		const out = formatRecurrence(
			base({ weekdays: [0], until: LOCAL_DEC_31 }),
			// locale is no longer used for date formatting (getDateLocale() drives the
			// output); the boundary now routes through formatDateLongMonth from date.ts.
			{ locale: 'en' }
		);
		expect(out).toBe('Every Monday until December 31, 2026');
	});

	it('omits boundary when includeBoundary=false', () => {
		expect(formatRecurrence(base({ weekdays: [0], count: 12 }), { includeBoundary: false })).toBe(
			'Every Monday'
		);
	});

	it('ignores invalid until', () => {
		expect(formatRecurrence(base({ weekdays: [0], until: 'not-a-date' }))).toBe('Every Monday');
	});
});

describe('parseExdates', () => {
	it('returns [] for nullish input', () => {
		expect(parseExdates(null)).toEqual([]);
		expect(parseExdates(undefined)).toEqual([]);
		expect(parseExdates([])).toEqual([]);
	});

	it('parses valid ISO strings in chronological order', () => {
		const result = parseExdates(['2026-02-01T10:00:00Z', '2026-01-01T10:00:00Z']);
		expect(result.map((d) => d.toISOString())).toEqual([
			'2026-01-01T10:00:00.000Z',
			'2026-02-01T10:00:00.000Z'
		]);
	});

	it('silently drops invalid entries', () => {
		const result = parseExdates(['2026-01-01T10:00:00Z', 'garbage', '']);
		expect(result).toHaveLength(1);
	});

	it('drops non-string entries defensively', () => {
		// Generator type says string[], but we accept the hostile input anyway.
		const result = parseExdates(['2026-01-01T10:00:00Z', 42 as unknown as string]);
		expect(result).toHaveLength(1);
	});
});

describe('mutualExclusionGuard', () => {
	it('passes when neither is set', () => {
		expect(mutualExclusionGuard({})).toEqual({ ok: true });
	});

	it('passes when only until is set', () => {
		expect(mutualExclusionGuard({ until: '2026-12-31T00:00:00Z' })).toEqual({ ok: true });
	});

	it('passes when only count is set', () => {
		expect(mutualExclusionGuard({ count: 5 })).toEqual({ ok: true });
	});

	it('fails when both are set', () => {
		expect(mutualExclusionGuard({ until: '2026-12-31T00:00:00Z', count: 5 })).toEqual({
			ok: false,
			reason: 'both_set'
		});
	});

	it('fails when count is zero or negative', () => {
		expect(mutualExclusionGuard({ count: 0 })).toEqual({ ok: false, reason: 'count_invalid' });
		expect(mutualExclusionGuard({ count: -3 })).toEqual({ ok: false, reason: 'count_invalid' });
	});

	it('fails when until is unparseable', () => {
		expect(mutualExclusionGuard({ until: 'nope' })).toEqual({
			ok: false,
			reason: 'until_invalid'
		});
	});
});

describe('inferBoundaryKind', () => {
	it('returns "count" when count is set', () => {
		expect(inferBoundaryKind(base({ count: 12 }))).toBe('count');
	});

	it('returns "until" when until is set', () => {
		expect(inferBoundaryKind(base({ until: '2026-12-31T00:00:00Z' }))).toBe('until');
	});

	it('returns "none" otherwise', () => {
		expect(inferBoundaryKind(base({}))).toBe('none');
	});

	it('prefers count over until if both are somehow set (UI should prevent this)', () => {
		expect(inferBoundaryKind(base({ count: 3, until: '2026-12-31T00:00:00Z' }))).toBe('count');
	});
});

describe('formatRecurrence — German locale', () => {
	afterEach(() => setLocale('en', { reload: false }));

	it('renders weekday names and lists in German', () => {
		setLocale('de', { reload: false });
		expect(weekdayLabel(0)).toBe('Montag');
		expect(weekdayLabel(2, 'short')).toBe('Mi');
		expect(formatRecurrence(base({ weekdays: [0, 2, 4] }))).toBe(
			'Jeden Montag, Mittwoch und Freitag'
		);
	});

	it.each([
		[base({ frequency: 'daily', weekdays: null }), 'Jeden Tag'],
		[base({ frequency: 'daily', interval: 3, weekdays: null }), 'Alle 3 Tage'],
		[base({ interval: 2, weekdays: [1, 3] }), 'Alle 2 Wochen am Dienstag und Donnerstag'],
		[base({ weekdays: [] }), 'Jede Woche'],
		[base({ frequency: 'monthly', monthly_type: 'day', day_of_month: 3 }), 'Jeden Monat am 3.'],
		[
			base({
				frequency: 'monthly',
				monthly_type: 'weekday',
				nth_weekday: 2,
				weekday: 1,
				interval: 2
			}),
			'Alle 2 Monate am zweiten Dienstag'
		],
		[base({ frequency: 'yearly', weekdays: null }), 'Jedes Jahr'],
		[base({ weekdays: [0], count: 12 }), 'Jeden Montag für 12 Termine'],
		[base({ weekdays: [0], count: 1 }), 'Jeden Montag für 1 Termin'],
		[base({ weekdays: [0], until: LOCAL_DEC_31 }), 'Jeden Montag bis 31. Dezember 2026']
	])('%j → "%s"', (rule, expected) => {
		setLocale('de', { reload: false });
		const out = formatRecurrence(rule);
		expect(out).toBe(expected);
		expect(out).not.toMatch(/\b(Every|every|and|until|for|occurrences?|on|the)\b/);
	});
});

describe('formatRecurrence — gendered nth weekday (it, pt)', () => {
	afterEach(() => setLocale('en', { reload: false }));
	const nthRule = (nth: 1 | -1, weekday: 0 | 1 | 5 | 6, interval = 1) =>
		base({ frequency: 'monthly', monthly_type: 'weekday', nth_weekday: nth, weekday, interval });

	it.each([
		['it', nthRule(1, 6), 'Ogni mese la prima domenica'],
		['it', nthRule(-1, 6), "Ogni mese l'ultima domenica"],
		['it', nthRule(1, 0), 'Ogni mese il primo lunedì'],
		['it', nthRule(-1, 0), "Ogni mese l'ultimo lunedì"],
		['it', nthRule(-1, 6, 2), "Ogni 2 mesi l'ultima domenica"],
		['pt', nthRule(1, 0), 'Todo mês na primeira segunda-feira'],
		['pt', nthRule(-1, 6), 'Todo mês no último domingo'],
		['pt', nthRule(1, 5), 'Todo mês no primeiro sábado'],
		['pt', nthRule(-1, 4 as 1), 'Todo mês na última sexta-feira'],
		['pt', nthRule(1, 0, 3), 'A cada 3 meses na primeira segunda-feira']
	] as const)('%s → "%s"', (loc, rule, expected) => {
		setLocale(loc, { reload: false });
		expect(formatRecurrence(rule)).toBe(expected);
	});
});

describe('formatRecurrence — Italian and French wording', () => {
	it('it: every 2 weeks on Sunday has no article ("il domenica" is wrong)', () => {
		setLocale('it', { reload: false });
		const out = formatRecurrence(base({ interval: 2, weekdays: [6] }));
		expect(out).toBe('Ogni 2 settimane: domenica');
		expect(out).not.toContain(' il ');
	});

	it('fr: day 1 of the month is "le 1er", other days stay "le N"', () => {
		setLocale('fr', { reload: false });
		const monthly = (day: number, interval = 1) =>
			formatRecurrence(
				base({ frequency: 'monthly', monthly_type: 'day', day_of_month: day, interval })
			);
		expect(monthly(1)).toBe('Chaque mois le 1er');
		expect(monthly(1, 2)).toBe('Tous les 2 mois le 1er');
		expect(monthly(15)).toBe('Chaque mois le 15');
	});
});
