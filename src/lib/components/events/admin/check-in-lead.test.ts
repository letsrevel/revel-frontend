import { afterEach, describe, expect, it } from 'vitest';
import {
	checkInLeadLabel,
	checkInLeadOptions,
	resolveCheckInOpening,
	resolveCheckInOpeningLocal
} from './check-in-lead';

describe('checkInLeadLabel', () => {
	it.each([
		[0, 'At event start'],
		[15, '15 minutes before event start'],
		[60, '1 hour before event start'],
		[90, '1 hour 30 minutes before event start'],
		[1440, '24 hours before event start']
	])('%i minutes', (minutes, expected) => {
		expect(checkInLeadLabel(minutes)).toBe(expected);
	});
});

describe('checkInLeadOptions', () => {
	it('offers the presets and marks 1 hour as the default', () => {
		const options = checkInLeadOptions(60);
		expect(options.map((o) => o.value)).toEqual([0, 15, 30, 60, 120, 180, 360, 720, 1440]);
		expect(options.filter((o) => o.label.includes('(default)')).map((o) => o.value)).toEqual([60]);
	});

	it('adds a value outside the presets, in order', () => {
		const options = checkInLeadOptions(45);
		expect(options.map((o) => o.value)).toEqual([0, 15, 30, 45, 60, 120, 180, 360, 720, 1440]);
		expect(options[3].label).toBe('45 minutes before event start');
	});
});

describe('resolveCheckInOpening', () => {
	const start = '2026-08-01T18:00:00Z';

	it('is the start minus the lead', () => {
		expect(resolveCheckInOpening({ start, check_in_lead_minutes: 0 })?.toISOString()).toBe(
			'2026-08-01T18:00:00.000Z'
		);
		expect(resolveCheckInOpening({ start, check_in_lead_minutes: 45 })?.toISOString()).toBe(
			'2026-08-01T17:15:00.000Z'
		);
	});

	it('uses 1 hour when the lead is unknown', () => {
		expect(resolveCheckInOpening({ start })?.toISOString()).toBe('2026-08-01T17:00:00.000Z');
	});

	it('prefers the exact time', () => {
		expect(
			resolveCheckInOpening({
				start,
				check_in_starts_at: '2026-08-01T10:00:00Z',
				check_in_lead_minutes: 45
			})?.toISOString()
		).toBe('2026-08-01T10:00:00.000Z');
	});

	it('is unknown without a readable start', () => {
		expect(resolveCheckInOpening({ start: '' })).toBeNull();
		expect(resolveCheckInOpening({ start: 'garbage' })).toBeNull();
		expect(resolveCheckInOpeningLocal({ start: '' })).toBe('');
	});
});

describe('resolveCheckInOpeningLocal on a clock-change night', () => {
	const originalTz = process.env.TZ;
	afterEach(() => {
		if (originalTz === undefined) delete process.env.TZ;
		else process.env.TZ = originalTz;
	});

	it('counts elapsed time, not local clock time', () => {
		process.env.TZ = 'Europe/Vienna';
		// 02:00 jumps to 03:00: two hours before 04:00 is 01:00 on the clock.
		expect(
			resolveCheckInOpeningLocal({ start: '2026-03-29T04:00', check_in_lead_minutes: 120 })
		).toBe('2026-03-29T01:00');
	});
});
