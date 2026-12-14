import { describe, it, expect } from 'vitest';
import { groupPricePrefill } from './ticket-group';

const tier = { pwyc_min: '5.00' };

describe('groupPricePrefill', () => {
	it('uses the recorded group price for a companion', () => {
		const comp = { id: 'C', group_id: 'L', price_paid: '0.00', group_price_paid: '40.00', tier };
		expect(groupPricePrefill(comp)).toBe('40.00');
	});

	it('is empty for a companion with no positive group price', () => {
		const comp = { id: 'C', group_id: 'L', price_paid: '0.00', tier };
		expect(groupPricePrefill(comp)).toBe('');
		expect(groupPricePrefill({ ...comp, group_price_paid: null })).toBe('');
		expect(groupPricePrefill({ ...comp, group_price_paid: '0.00' })).toBe('');
	});

	it('keeps the single-ticket prefill for a lead', () => {
		const lead = { id: 'L', group_id: 'L', price_paid: null, group_price_paid: '12.50', tier };
		expect(groupPricePrefill(lead)).toBe('5.00');
		expect(groupPricePrefill({ ...lead, price_paid: '12.50' })).toBe('12.50');
	});
});
