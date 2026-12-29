import { describe, expect, it } from 'vitest';
import { holdsOwnTicket } from './own-ticket';

const ticket = (over: object = {}) => ({ status: 'active', tier: { id: 't1' }, ...over });

describe('holdsOwnTicket', () => {
	it('counts a ticket of the tier that is not cancelled', () => {
		expect(holdsOwnTicket([ticket()], 't1')).toBe(true);
		expect(holdsOwnTicket([ticket({ status: 'pending' })], 't1')).toBe(true);
		expect(holdsOwnTicket([ticket({ day_member: null })], 't1')).toBe(true);
	});

	it('does not count another tier, a cancelled ticket or a ticket for another person', () => {
		expect(holdsOwnTicket([ticket()], 't2')).toBe(false);
		expect(holdsOwnTicket([ticket({ status: 'cancelled' })], 't1')).toBe(false);
		expect(holdsOwnTicket([ticket({ series_pass: { id: 'p1' } })], 't1')).toBe(false);
		expect(holdsOwnTicket([ticket({ day_member: { state: 'waiting' } })], 't1')).toBe(false);
	});
});
