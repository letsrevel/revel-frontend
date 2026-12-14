import { describe, it, expect } from 'vitest';
import { totalLabel } from './checkout-total';

describe('totalLabel', () => {
	it('shows a dash while the total is unknown', () => {
		expect(totalLabel(null, 'EUR')).toBe('—');
	});
	it('formats a known total', () => {
		expect(totalLabel('20.00', 'EUR')).toMatch(/20[.,]00/);
	});
});
