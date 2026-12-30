import { describe, it, expect } from 'vitest';
import { canRenameHolder } from './ticket-rename';

describe('canRenameHolder', () => {
	it.each(['pending', 'active'])('allows a %s ticket', (status) => {
		expect(canRenameHolder({ id: 't', status })).toBe(true);
	});

	it.each([
		['no ticket', null],
		['no id', { status: 'active' }],
		['another person', { id: 't', status: 'active', day_member: { state: 'waiting' } }],
		['checked in', { id: 't', status: 'checked_in' }],
		['cancelled', { id: 't', status: 'cancelled' }]
	])('refuses %s', (_name, ticket) => {
		expect(canRenameHolder(ticket)).toBe(false);
	});
});
