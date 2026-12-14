import { describe, it, expect } from 'vitest';
import { groupPricePrefill } from './ticket-group';

const tier = { pwyc_min: '5.00' };

describe('groupPricePrefill', () => {
	it('uses the lead price for a companion when the lead row is loaded', () => {
		const lead = { id: 'L', group_id: 'L', price_paid: '40.00', tier };
		const comp = { id: 'C', group_id: 'L', price_paid: '0.00', tier };
		expect(groupPricePrefill(comp, [comp, lead])).toBe('40.00');
	});

	it('is empty for a companion when the lead is not loaded or has no positive price', () => {
		const comp = { id: 'C', group_id: 'L', price_paid: '0.00', tier };
		expect(groupPricePrefill(comp, [comp])).toBe('');
		const lead = { id: 'L', group_id: 'L', price_paid: '0.00', tier };
		expect(groupPricePrefill(comp, [comp, lead])).toBe('');
		expect(groupPricePrefill(comp, [comp, { ...lead, price_paid: null }])).toBe('');
	});

	it('keeps the single-ticket prefill for a lead', () => {
		const lead = { id: 'L', group_id: 'L', price_paid: null, tier };
		expect(groupPricePrefill(lead, [lead])).toBe('5.00');
		expect(groupPricePrefill({ ...lead, price_paid: '12.50' }, [lead])).toBe('12.50');
	});
});
