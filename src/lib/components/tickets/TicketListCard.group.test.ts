import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import TicketListCard from './TicketListCard.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { UserTicketSchema } from '$lib/api/generated/types.gen';

const LEAD_ID = '12345678-aaaa-bbbb-cccc-ddddeeeeffff';

function ticket(overrides: Record<string, unknown> = {}): UserTicketSchema {
	return {
		id: 't1',
		status: 'active',
		created_at: '2026-12-01T10:00:00Z',
		group_id: null,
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

// /dashboard/tickets renders TicketListCard; the group badges must show there too (#1770 E2E).
describe('TicketListCard group badges', () => {
	it('shows no group badge for a single ticket', () => {
		renderCard(ticket());
		expect(screen.queryByTestId('group-ticket-badge')).toBeNull();
	});

	it('shows the group size and the lead badge on the lead ticket', () => {
		renderCard(ticket({ id: LEAD_ID, group_id: LEAD_ID }));
		expect(screen.getByTestId('group-ticket-badge')).toHaveTextContent('Group of 2');
		expect(screen.getByTestId('group-lead-badge')).toHaveTextContent('Main ticket');
	});

	it('shows the group badge but no lead badge on a companion', () => {
		renderCard(ticket({ id: 'companion-1', group_id: LEAD_ID }));
		expect(screen.getByTestId('group-ticket-badge')).toBeInTheDocument();
		expect(screen.queryByTestId('group-lead-badge')).toBeNull();
	});
});
