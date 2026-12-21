import { describe, it, expect } from 'vitest';
import { formatMonthYearShort } from './month-year';

describe('formatMonthYearShort', () => {
	it('uses a textual month in the page language', () => {
		expect(formatMonthYearShort('2026-06-15T18:00:00Z', 'en')).toBe('Jun 2026');
		expect(formatMonthYearShort('2026-06-15T18:00:00Z', 'de')).toMatch(/^Juni? 2026$/);
	});
	it('uses the event timezone for the month boundary', () => {
		const iso = '2026-06-30T23:30:00Z';
		expect(formatMonthYearShort(iso, 'en', 'UTC')).toBe('Jun 2026');
		expect(formatMonthYearShort(iso, 'en', 'Europe/Vienna')).toBe('Jul 2026');
	});
	it('returns empty for a missing, invalid date and survives a bad timezone', () => {
		expect(formatMonthYearShort(null, 'en')).toBe('');
		expect(formatMonthYearShort('nope', 'en')).toBe('');
		expect(formatMonthYearShort('2026-06-15T18:00:00Z', 'en', 'Not/AZone')).toBe('Jun 2026');
	});
});
