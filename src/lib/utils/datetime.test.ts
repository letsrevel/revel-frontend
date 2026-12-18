import { describe, it, expect } from 'vitest';
import { toDateTimeLocal, toISOString } from './datetime';

describe('toISOString', () => {
	it('drops seconds and milliseconds that iOS WebKit adds (#1517)', () => {
		expect(toISOString('2026-12-18T17:00:41.512')).toMatch(/^2026-12-18T17:00:00[+-]\d{2}:\d{2}$/);
	});

	it('converts a plain YYYY-MM-DDTHH:mm value', () => {
		expect(toISOString('2026-12-18T17:00')).toMatch(/^2026-12-18T17:00:00[+-]\d{2}:\d{2}$/);
	});

	it('returns null for empty or malformed input', () => {
		expect(toISOString('')).toBeNull();
		expect(toISOString(null)).toBeNull();
		expect(toISOString('not a date')).toBeNull();
		expect(toISOString('2026-13-45T99:99')).toBeNull();
	});

	it('keeps a local time inside a spring-forward DST gap', () => {
		const previousTz = process.env.TZ;
		process.env.TZ = 'Europe/Vienna';
		try {
			expect(toISOString('2027-03-28T02:30')).toMatch(/^2027-03-28T02:30:00[+-]\d{2}:\d{2}$/);
		} finally {
			if (previousTz === undefined) delete process.env.TZ;
			else process.env.TZ = previousTz;
		}
	});

	it('rejects trailing garbage and impossible calendar dates', () => {
		expect(toISOString('2026-12-18T17:00garbage')).toBeNull();
		expect(toISOString('2026-02-30T17:00')).toBeNull();
		expect(toISOString('2026-02-28T17:00')).not.toBeNull();
	});
});

describe('toDateTimeLocal', () => {
	it('returns an empty string for an invalid date instead of NaN parts (#1517)', () => {
		expect(toDateTimeLocal('NaN-NaN-NaNTNaN:NaN')).toBe('');
		expect(toDateTimeLocal('2026-12-18T17:00:41.512:00+01:00')).toBe('');
	});

	it('round-trips a valid local value', () => {
		const iso = toISOString('2026-12-18T17:00');
		expect(toDateTimeLocal(iso)).toBe('2026-12-18T17:00');
	});
});
