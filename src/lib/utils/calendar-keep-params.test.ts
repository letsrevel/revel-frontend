import { describe, it, expect } from 'vitest';
import { keepCalendarParams } from './calendar';

const url = (qs: string) => new URL(`http://localhost/events?${qs}`);

describe('keepCalendarParams', () => {
	it('copies the calendar params that are present', () => {
		const out = keepCalendarParams(
			new URLSearchParams('search=jazz'),
			url('viewMode=calendar&view=week&year=2026&month=7&week=28&order_by=name')
		);
		expect(out.get('search')).toBe('jazz');
		expect(out.get('viewMode')).toBe('calendar');
		expect(out.get('view')).toBe('week');
		expect(out.get('year')).toBe('2026');
		expect(out.get('month')).toBe('7');
		expect(out.get('week')).toBe('28');
		expect(out.has('order_by')).toBe(false);
	});

	it('invents no defaults when the URL has none', () => {
		const out = keepCalendarParams(new URLSearchParams('search=jazz'), url('search=jazz'));
		expect(out.toString()).toBe('search=jazz');
	});

	it('overrides a value that is already set', () => {
		const out = keepCalendarParams(new URLSearchParams('year=1999'), url('year=2026'));
		expect(out.get('year')).toBe('2026');
	});
});
