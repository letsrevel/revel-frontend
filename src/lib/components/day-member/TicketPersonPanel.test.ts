import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import MyTicket from '$lib/components/tickets/MyTicket.svelte';
import MyTicketModal from '$lib/components/tickets/MyTicketModal.svelte';
import TicketPersonPanel from './TicketPersonPanel.svelte';
import TicketPersonSummary from './TicketPersonSummary.svelte';
import type { BuyerDayMemberSchema, UserTicketSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { accessToken: 'tok', user: { id: 'u1' } }
}));
vi.mock('qrcode', () => ({
	default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,x') }
}));

const member = (over: Partial<BuyerDayMemberSchema> = {}): BuyerDayMemberSchema => ({
	state: 'waiting',
	full_name: 'Bea Rossi',
	email: 'bea@example.com',
	email_status: 'sent',
	...over
});
const nobody = member({
	state: 'deleted',
	full_name: null,
	email: null,
	email_status: null
});

function ticket(day_member: BuyerDayMemberSchema | null, over: object = {}): UserTicketSchema {
	return {
		id: 't1',
		status: 'active',
		created_at: '2026-12-01T10:00:00Z',
		guest_name: 'Holder Name',
		group_size: null,
		group_members: [],
		tier: { id: 'tier-1', name: 'Day', payment_method: 'free' },
		day_member,
		...over
	} as unknown as UserTicketSchema;
}

function mount(component: unknown, componentProps: Record<string, unknown>) {
	return render(QueryClientTestWrapper, {
		props: { client: new QueryClient(), component: component as never, componentProps }
	});
}

describe('TicketPersonPanel', () => {
	it('shows the person, the email and the email status, and offers no change', () => {
		render(TicketPersonPanel, { props: { dayMember: member({ email_status: 'not_sent' }) } });
		expect(screen.getByText('This ticket is for Bea Rossi.')).toBeInTheDocument();
		expect(screen.getByText('bea@example.com')).toBeInTheDocument();
		expect(screen.getByText('Waiting for the check-in')).toBeInTheDocument();
		expect(screen.getByText(/could not be sent/)).toBeInTheDocument();
		expect(screen.queryByRole('button')).not.toBeInTheDocument();
		expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
	});

	it('says that the data is deleted, and offers no action', () => {
		render(TicketPersonPanel, { props: { dayMember: { ...nobody, email_status: 'sent' } } });
		expect(screen.getByText('Data deleted')).toBeInTheDocument();
		expect(screen.getByText(/name and email of this person were deleted/)).toBeInTheDocument();
		expect(screen.queryByText(/The email with the ticket/)).not.toBeInTheDocument();
		expect(screen.queryByRole('button')).not.toBeInTheDocument();
	});
});

describe('a ticket for another person in the buyer views', () => {
	const views = [
		['MyTicket', MyTicket],
		['MyTicketModal', MyTicketModal]
	] as const;
	const props = (component: unknown, t: UserTicketSchema) =>
		component === MyTicket
			? { ticket: t, eventName: 'Party' }
			: { open: true, tickets: t, eventName: 'Party' };

	it.each(views)('%s shows the person and no holder name', (_name, component) => {
		mount(component, props(component, ticket(member())));
		expect(screen.getByTestId('ticket-person-panel')).toBeInTheDocument();
		expect(screen.queryByText('Holder Name')).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /holder/i })).not.toBeInTheDocument();
		expect(screen.queryByText('Your Ticket')).not.toBeInTheDocument();
	});

	it.each(views)('%s is unchanged without a person', (_name, component) => {
		mount(component, props(component, ticket(null)));
		expect(screen.queryByTestId('ticket-person-panel')).not.toBeInTheDocument();
		expect(screen.getByText('Holder Name')).toBeInTheDocument();
	});

	it('keeps the QR code of the buyer', async () => {
		mount(MyTicketModal, props(MyTicketModal, ticket(member())));
		expect(await screen.findByAltText('Ticket QR Code')).toBeInTheDocument();
	});

	it('shows the person of the ticket that is open', async () => {
		const other = ticket(member({ full_name: 'Dan Neri' }), { id: 't2' });
		mount(MyTicketModal, { open: true, tickets: [ticket(member()), other], eventName: 'Party' });
		await userEvent.setup().click(screen.getByRole('button', { name: 'Next ticket' }));
		expect(screen.getByTestId('ticket-person-panel')).toHaveTextContent('Dan Neri');
		expect(screen.getByTestId('ticket-person-panel')).not.toHaveTextContent('Bea Rossi');
	});

	it.each(views)('%s says that the data of the person is deleted', (_name, component) => {
		mount(component, props(component, ticket(nobody)));
		expect(screen.getByText('Data deleted')).toBeInTheDocument();
	});

	it('names the window of a ticket without a person neutrally', () => {
		mount(MyTicketModal, props(MyTicketModal, ticket(nobody)));
		expect(screen.getByRole('dialog', { name: 'Ticket for another person' })).toBeInTheDocument();
	});
});

describe('TicketPersonSummary', () => {
	it('says that the ticket of a cancelled event is cancelled, when the name is gone', () => {
		// The buyer's ticket stays active then, so the card says it nowhere else.
		render(TicketPersonSummary, { props: { dayMember: { ...nobody, state: 'cancelled' } } });
		expect(screen.getByText('Cancelled')).toBeInTheDocument();
	});

	it('names the person', () => {
		render(TicketPersonSummary, { props: { dayMember: member() } });
		expect(screen.getByText('This ticket is for Bea Rossi.')).toBeInTheDocument();
	});

	it('shows the badge when the data is deleted', () => {
		render(TicketPersonSummary, { props: { dayMember: nobody } });
		expect(screen.getByText('Data deleted')).toBeInTheDocument();
	});
});
