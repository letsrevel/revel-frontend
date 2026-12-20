import { describe, it, expect } from 'vitest';
import { isComplimentary } from './complimentary';

describe('isComplimentary', () => {
	it.each(['invitation_comp', 'box_office_comp'])('is true for %s', (v) => {
		expect(isComplimentary(v)).toBe(true);
	});
	it.each(['checkout', 'box_office_sale', 'series_pass'])('is false for %s', (v) => {
		expect(isComplimentary(v)).toBe(false);
	});
	it('is false for null and undefined', () => {
		expect(isComplimentary(null)).toBe(false);
		expect(isComplimentary(undefined)).toBe(false);
	});
});
