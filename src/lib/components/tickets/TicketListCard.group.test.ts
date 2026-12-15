import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import TicketListCard from './TicketListCard.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { UserTicketSchema } from '$lib/api/generated/types.gen';

function ticket(overrides: Record<string, unknown> = {}): UserTicketSchema {
	return {
		id: 't1',
		status: 'active',
		created_at: '2026-12-01T10:00:00Z',
		group_size: null,
		group_members: [],
		tier: { id: 'tier-1', name: 'Couples', payment_method: 'free', people_per_ticket: 2 },
		event: {
			id: 'ev-1',
			name: 'Party',
			slug: 'party',
			start: '2026-12-20T20:00:00Z',
			end: '2026-12-21T02:00:00Z',
			organization: { id: 'org-1', name: 'Org', slug: 'org' }
		},
		...overrides
	} as unknown as UserTicketSchema;
}

function renderCard(t: UserTicketSchema) {
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: TicketListCard,
			componentProps: { ticket: t }
		}
	});
}

// /dashboard/tickets renders TicketListCard; a group is ONE ticket there (#1770).
describe('TicketListCard group ticket', () => {
	it('shows no group badge for a single ticket', () => {
		renderCard(ticket());
		expect(screen.queryByTestId('group-ticket-badge')).toBeNull();
	});

	it('shows the group size badge and the other names, with no lead badge', () => {
		renderCard(
			ticket({
				group_size: 3,
				group_members: [
					{ id: 'm1', guest_name: 'Bea' },
					{ id: 'm2', guest_name: 'Cy' }
				]
			})
		);
		expect(screen.getByTestId('group-ticket-badge')).toHaveTextContent('Group ticket, admits 3');
		expect(screen.getByTestId('group-ticket-members')).toHaveTextContent('With Bea, Cy');
		expect(screen.queryByTestId('group-lead-badge')).toBeNull();
		expect(screen.queryByText('Main ticket')).toBeNull();
	});
});
