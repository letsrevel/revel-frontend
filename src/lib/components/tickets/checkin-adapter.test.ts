import { describe, it, expect } from 'vitest';
import { toCheckInTicket } from './checkin-adapter';
import type { AdminTicketDetailSchema, AdminTicketSchema } from '$lib/api/generated/types.gen';

const user = { first_name: 'Ada', last_name: 'L', email: 'ada@example.com' };

describe('toCheckInTicket group_price_paid', () => {
	it('carries the recorded group price from a list row', () => {
		const row = { id: 't', status: 'active', user, group_price_paid: '30.00' };
		expect(toCheckInTicket(row as unknown as AdminTicketSchema).group_price_paid).toBe('30.00');
	});

	it('carries it from the single-ticket detail (scan path)', () => {
		const detail = {
			id: 't',
			status: 'active',
			user,
			group_price_paid: '12.50',
			private_note: 'x'
		};
		expect(toCheckInTicket(detail as unknown as AdminTicketDetailSchema).group_price_paid).toBe(
			'12.50'
		);
	});

	it('is null/undefined for a single ticket', () => {
		const row = { id: 't', status: 'active', user, group_price_paid: null };
		expect(
			toCheckInTicket(row as unknown as AdminTicketSchema).group_price_paid ?? null
		).toBeNull();
	});
});
