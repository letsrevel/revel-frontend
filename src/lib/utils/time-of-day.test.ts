import { describe, it, expect, vi, beforeEach } from 'vitest';

const locale = vi.hoisted(() => ({ value: 'en-US' }));
vi.mock('$lib/utils/date', () => ({
	formatTimeOfDay: (iso: string, tz?: string) =>
		new Intl.DateTimeFormat(locale.value, {
			hour: 'numeric',
			minute: '2-digit',
			timeZone: tz
		}).format(new Date(iso))
}));

import { formatHourOfDay } from './time-of-day';

describe('formatHourOfDay', () => {
	beforeEach(() => {
		locale.value = 'en-US';
	});

	it('uses the 12-hour clock for en-US', () => {
		expect(formatHourOfDay(9)).toMatch(/^9:00\s?AM$/);
		expect(formatHourOfDay(21)).toMatch(/^9:00\s?PM$/);
	});

	it('uses the 24-hour clock for de-DE', () => {
		locale.value = 'de-DE';
		expect(formatHourOfDay(9)).toMatch(/^0?9:00$/);
		expect(formatHourOfDay(21)).toBe('21:00');
	});
});
