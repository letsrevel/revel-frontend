import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import GroupTicketSummary from './GroupTicketSummary.svelte';

const members = [
	{ id: 'm1', guest_name: 'Bea' },
	{ id: 'm2', guest_name: 'Cy' }
];

describe('GroupTicketSummary', () => {
	it('shows the badge with the count and the other names', () => {
		render(GroupTicketSummary, { ticket: { group_size: 3, group_members: members } });
		expect(screen.getByTestId('group-ticket-badge')).toHaveTextContent('Group ticket, admits 3');
		expect(screen.getByTestId('group-ticket-members')).toHaveTextContent('With Bea, Cy');
	});

	it('renders nothing for a single ticket', () => {
		const { container } = render(GroupTicketSummary, {
			ticket: { group_size: null, group_members: [] }
		});
		expect(screen.queryByTestId('group-ticket-badge')).toBeNull();
		expect(container.textContent?.trim()).toBe('');
	});

	it('renders nothing when group_size is 1', () => {
		render(GroupTicketSummary, { ticket: { group_size: 1 } });
		expect(screen.queryByTestId('group-ticket-badge')).toBeNull();
	});

	it('hides the names line when showMembers is false', () => {
		render(GroupTicketSummary, {
			ticket: { group_size: 3, group_members: members },
			showMembers: false
		});
		expect(screen.getByTestId('group-ticket-badge')).toBeInTheDocument();
		expect(screen.queryByTestId('group-ticket-members')).toBeNull();
	});

	it('shows no names line when the other people have no names', () => {
		render(GroupTicketSummary, {
			ticket: { group_size: 2, group_members: [{ id: 'm1', guest_name: '' }] }
		});
		expect(screen.getByTestId('group-ticket-badge')).toBeInTheDocument();
		expect(screen.queryByTestId('group-ticket-members')).toBeNull();
	});
});
