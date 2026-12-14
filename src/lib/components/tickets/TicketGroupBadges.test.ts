import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import TicketCardList from './TicketCardList.svelte';
import TicketTable from './TicketTable.svelte';
import MyTicket from './MyTicket.svelte';
import type { AdminTicketSchema } from '$lib/api/generated/types.gen';

function ticket(overrides: Record<string, unknown> = {}): AdminTicketSchema {
	return {
		id: 't1',
		user: { id: 'u1', email: 'alice@example.com', first_name: 'Alice', last_name: 'Anderson' },
		tier: { name: 'General', payment_method: 'free', currency: 'EUR', people_per_ticket: 4 },
		guest_name: '',
		created_at: '2026-01-01T00:00:00Z',
		status: 'active',
		group_id: null,
		...overrides
	} as unknown as AdminTicketSchema;
}

const LEAD_ID = '12345678-aaaa-bbbb-cccc-ddddeeeeffff';

const VIEWS = [
	['TicketCardList', TicketCardList],
	['TicketTable', TicketTable]
] as const;

function renderView(view: (typeof VIEWS)[number][1], tickets: AdminTicketSchema[]) {
	const noop = vi.fn();
	return render(view as typeof TicketCardList, {
		props: {
			tickets,
			checkInPending: false,
			confirmPaymentPending: false,
			cancelTicketPending: false,
			addMemberPending: false,
			unconfirmPaymentPending: false,
			tiersLoading: false,
			onCheckIn: noop,
			onConfirmPayment: noop,
			onMakeMember: noop,
			onCancelTicket: noop,
			onBlacklist: noop,
			onUnconfirmPayment: noop
		}
	});
}

describe.each(VIEWS)('%s group badges', (_name, view) => {
	it('shows no group badge for a single ticket', () => {
		renderView(view, [ticket()]);
		expect(screen.queryByTestId('group-ticket-badge')).not.toBeInTheDocument();
		expect(screen.queryByTestId('group-id-label')).not.toBeInTheDocument();
	});

	it('shows the group badge, the short group id and the lead badge on the lead ticket', () => {
		renderView(view, [ticket({ id: LEAD_ID, group_id: LEAD_ID })]);
		expect(screen.getByTestId('group-ticket-badge')).toHaveTextContent('Group of 4');
		expect(screen.getByTestId('group-lead-badge')).toBeInTheDocument();
		expect(screen.getByTestId('group-id-label')).toHaveTextContent('Group 12345678');
	});

	it('renders no count badge when the group size is unknown, but keeps lead badge and id', () => {
		renderView(view, [
			ticket({
				id: LEAD_ID,
				group_id: LEAD_ID,
				tier: { name: 'General', payment_method: 'free', currency: 'EUR' }
			})
		]);
		expect(screen.queryByTestId('group-ticket-badge')).not.toBeInTheDocument();
		expect(screen.getByTestId('group-lead-badge')).toBeInTheDocument();
		expect(screen.getByTestId('group-id-label')).toBeInTheDocument();
	});

	it('shows the group badge but no lead badge on a companion', () => {
		renderView(view, [ticket({ id: 'other-id', group_id: LEAD_ID })]);
		expect(screen.getByTestId('group-ticket-badge')).toBeInTheDocument();
		expect(screen.queryByTestId('group-lead-badge')).not.toBeInTheDocument();
	});
});

describe.each(VIEWS)('%s group price cell', (_name, view) => {
	it('shows "Included in the group price" for a companion', () => {
		renderView(view, [ticket({ id: 'other-id', group_id: LEAD_ID, price_paid: '0.00' })]);
		expect(screen.getAllByText('Included in the group price').length).toBeGreaterThan(0);
	});

	it('shows the formatted price for the lead and for a single ticket', () => {
		renderView(view, [
			ticket({ id: LEAD_ID, group_id: LEAD_ID, price_paid: '30.00' }),
			ticket({ id: 'solo', price_paid: '12.00' })
		]);
		expect(screen.queryByText('Included in the group price')).not.toBeInTheDocument();
		expect(screen.getAllByText(/30/).length).toBeGreaterThan(0);
	});
});

describe('MyTicket group badges', () => {
	function mine(overrides: Record<string, unknown> = {}) {
		return {
			ticket: {
				id: 't1',
				status: 'active',
				tier: { name: 'General', payment_method: 'free', people_per_ticket: 3 },
				...overrides
			},
			eventName: 'Party'
		};
	}

	it('shows no badge for a single ticket', () => {
		render(MyTicket, { props: mine() as never });
		expect(screen.queryByTestId('group-ticket-badge')).not.toBeInTheDocument();
	});

	it('shows the group size and the lead badge for the lead', () => {
		render(MyTicket, { props: mine({ id: LEAD_ID, group_id: LEAD_ID }) as never });
		expect(screen.getByTestId('group-ticket-badge')).toHaveTextContent('Group of 3');
		expect(screen.getByTestId('group-lead-badge')).toBeInTheDocument();
	});

	it('shows no lead badge for a companion', () => {
		render(MyTicket, { props: mine({ id: 'x', group_id: LEAD_ID }) as never });
		expect(screen.getByTestId('group-ticket-badge')).toBeInTheDocument();
		expect(screen.queryByTestId('group-lead-badge')).not.toBeInTheDocument();
	});
});
