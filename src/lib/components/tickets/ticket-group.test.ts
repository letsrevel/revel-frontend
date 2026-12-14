import { describe, it, expect } from 'vitest';
import { groupPricePrefill, orderGroupsLeadFirst } from './ticket-group';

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

describe('orderGroupsLeadFirst', () => {
	it('puts each lead first, keeps groups together and the rest stable', () => {
		const tickets = [
			{ id: 'S1' },
			{ id: 'C1', group_id: 'L1' },
			{ id: 'L1', group_id: 'L1' },
			{ id: 'S2' },
			{ id: 'C2', group_id: 'L2' },
			{ id: 'L2', group_id: 'L2' }
		];
		expect(orderGroupsLeadFirst(tickets).map((t) => t.id)).toEqual([
			'S1',
			'L1',
			'C1',
			'S2',
			'L2',
			'C2'
		]);
	});
});
