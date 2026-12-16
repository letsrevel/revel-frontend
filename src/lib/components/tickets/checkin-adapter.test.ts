import { describe, it, expect } from 'vitest';
import { toCheckInTicket } from './checkin-adapter';
import type { AdminTicketDetailSchema, AdminTicketSchema } from '$lib/api/generated/types.gen';

const user = { first_name: 'Ada', last_name: 'L', email: 'ada@example.com' };

describe('toCheckInTicket group fields (#1770)', () => {
	const members = [{ id: 'm1', guest_name: 'Bo' }];

	it('passes group_size and group_members through from a list row', () => {
		const row = { id: 't', status: 'active', user, group_size: 2, group_members: members };
		const out = toCheckInTicket(row as unknown as AdminTicketSchema);
		expect(out.group_size).toBe(2);
		expect(out.group_members).toEqual(members);
	});

	it('passes them through from the single-ticket detail (scan path)', () => {
		const detail = {
			id: 't',
			status: 'active',
			user,
			group_size: 3,
			group_members: members,
			private_note: 'x'
		};
		const out = toCheckInTicket(detail as unknown as AdminTicketDetailSchema);
		expect(out.group_size).toBe(3);
		expect(out.group_members).toEqual(members);
	});

	it('is null size and no members for a single ticket', () => {
		const row = { id: 't', status: 'active', user, group_size: null };
		const out = toCheckInTicket(row as unknown as AdminTicketSchema);
		expect(out.group_size).toBeNull();
		expect(out.group_members).toEqual([]);
	});
});
