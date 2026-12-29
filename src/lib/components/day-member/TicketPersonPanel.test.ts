import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import MyTicket from '$lib/components/tickets/MyTicket.svelte';
import MyTicketModal from '$lib/components/tickets/MyTicketModal.svelte';
import TicketPersonPanel from './TicketPersonPanel.svelte';
import TicketPersonSummary from './TicketPersonSummary.svelte';
import type { BuyerDayMemberSchema, UserTicketSchema } from '$lib/api/generated/types.gen';

const auth = vi.hoisted(() => ({
	accessToken: 'tok' as string | null,
	user: { id: 'u1' }
}));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: auth }));
vi.mock('qrcode', () => ({
	default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,x') }
}));

const member = (over: Partial<BuyerDayMemberSchema> = {}): BuyerDayMemberSchema => ({
	state: 'waiting',
	full_name: 'Bea Rossi',
	email: 'bea@example.com',
	email_status: 'sent',
	can_change: true,
	changes_left: 3,
	...over
});
const nobody = member({
	state: 'needs_person',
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

const fetchMock = vi.fn();
const json = (body: unknown, status = 200): Response =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});

beforeEach(() => {
	auth.accessToken = 'tok';
	auth.user = { id: 'u1' };
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function mount(component: unknown, componentProps: Record<string, unknown>) {
	const client = new QueryClient();
	const invalidate = vi.spyOn(client, 'invalidateQueries');
	const view = render(QueryClientTestWrapper, {
		props: { client, component: component as never, componentProps }
	});
	return { ...view, invalidate };
}

async function enter(name: string, email: string) {
	const user = userEvent.setup();
	const nameField = screen.getByLabelText('Full name');
	const emailField = screen.getByLabelText('Email');
	await user.clear(nameField);
	await user.type(nameField, name);
	await user.clear(emailField);
	await user.type(emailField, email);
	await user.click(screen.getByRole('button', { name: 'Save and send the ticket' }));
}

async function change(name = 'Cleo Verdi', email = 'cleo@example.com') {
	await userEvent.setup().click(screen.getByRole('button', { name: 'Change person' }));
	await enter(name, email);
}

const saved = ticket(member({ full_name: 'Cleo Verdi', email: 'cleo@example.com' }));

describe('TicketPersonPanel', () => {
	it('shows the person, the email and the email status', () => {
		mount(TicketPersonPanel, { ticket: ticket(member({ email_status: 'not_sent' })) });
		expect(screen.getByText('This ticket is for Bea Rossi.')).toBeInTheDocument();
		expect(screen.getByText('bea@example.com')).toBeInTheDocument();
		expect(screen.getByText(/could not be sent/)).toBeInTheDocument();
	});

	it('asks for a person when the ticket has none', () => {
		mount(TicketPersonPanel, { ticket: ticket(nobody) });
		expect(screen.getByText(/Nobody is entered/)).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Enter a person' })).toBeInTheDocument();
	});

	it.each([member({ can_change: false }), { ...nobody, can_change: false }])(
		'offers no change and asks for nothing when the API allows none',
		(person) => {
			mount(TicketPersonPanel, { ticket: ticket(person) });
			expect(screen.getByTestId('ticket-person-panel')).toBeInTheDocument();
			expect(screen.queryByRole('button')).not.toBeInTheDocument();
			expect(screen.queryByText(/Nobody is entered/)).not.toBeInTheDocument();
		}
	);

	it('saves with the bearer token, shows the new person and refreshes', async () => {
		fetchMock.mockResolvedValue(json(saved));
		const onChanged = vi.fn();
		const { invalidate } = mount(TicketPersonPanel, { ticket: ticket(member()), onChanged });
		await change();

		await screen.findByText('This ticket is for Cleo Verdi.');
		const request = fetchMock.mock.calls[0][0] as Request;
		expect(request.method).toBe('PUT');
		expect(request.url).toContain('/api/dashboard/tickets/t1/day-member');
		expect(request.headers.get('Authorization')).toBe('Bearer tok');
		await expect(request.json()).resolves.toEqual({
			full_name: 'Cleo Verdi',
			email: 'cleo@example.com'
		});
		expect(screen.getByText(/^Saved\./)).toHaveAttribute('role', 'status');
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ['dashboard-tickets'] });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ['event-status'] });
		expect(onChanged).toHaveBeenCalledOnce();
		await waitFor(() =>
			expect(screen.getByRole('button', { name: 'Change person' })).toHaveFocus()
		);
	});

	it.each([
		['day_member_duplicate', 400, /already on another ticket/],
		['day_member_is_buyer', 400, /your own email/],
		['day_member_declined', 400, /deleted their data/],
		['day_member_limit', 429, /cannot enter more people today/]
	])('puts the refusal %s at the form', async (code, status, text) => {
		fetchMock.mockResolvedValue(json({ detail: 'x', code }, status));
		mount(TicketPersonPanel, { ticket: ticket(member()) });
		await change();
		expect(await screen.findByText(text)).toBeInTheDocument();
		expect(screen.getByLabelText('Full name')).toHaveValue('Cleo Verdi');
	});

	it('puts a 422 at its field', async () => {
		fetchMock.mockResolvedValue(json({ detail: [{ loc: ['body', 'data', 'email'] }] }, 422));
		mount(TicketPersonPanel, { ticket: ticket(member()) });
		await change();
		await waitFor(() =>
			expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
		);
	});

	it.each([
		[429, /Too many attempts/],
		[404, /Ticket not found/]
	])('says what happened on a %s without a code', async (status, text) => {
		fetchMock.mockResolvedValue(json({ detail: 'x' }, status));
		mount(TicketPersonPanel, { ticket: ticket(member()) });
		await change();
		expect(await screen.findByText(text)).toBeInTheDocument();
	});

	it('ignores the answer after the account changed', async () => {
		let answer!: (response: Response) => void;
		fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
		const onChanged = vi.fn();
		mount(TicketPersonPanel, { ticket: ticket(member()), onChanged });
		await change();
		await waitFor(() => expect(fetchMock).toHaveBeenCalled());
		auth.user = { id: 'u2' };
		answer(json(saved));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(screen.queryByText('This ticket is for Cleo Verdi.')).not.toBeInTheDocument();
		expect(onChanged).not.toHaveBeenCalled();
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

	it('does not show a late answer on another ticket', async () => {
		let answer!: (response: Response) => void;
		fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
		const other = ticket(member({ full_name: 'Dan Neri' }), { id: 't2' });
		const onPersonChanged = vi.fn();
		mount(MyTicketModal, {
			open: true,
			tickets: [ticket(member()), other],
			eventName: 'Party',
			onPersonChanged
		});
		await change();
		await waitFor(() => expect(fetchMock).toHaveBeenCalled());
		await userEvent.setup().click(screen.getByRole('button', { name: 'Next ticket' }));
		answer(json(saved));

		// The server changed, so the data is read again.
		await waitFor(() => expect(onPersonChanged).toHaveBeenCalled());
		expect(screen.getByTestId('ticket-person-panel')).toHaveTextContent('Dan Neri');
		expect(screen.queryByText('This ticket is for Cleo Verdi.')).not.toBeInTheDocument();
		expect(screen.queryByText(/^Saved\./)).not.toBeInTheDocument();
	});
});

describe('TicketPersonSummary', () => {
	it('names the person', () => {
		render(TicketPersonSummary, { props: { dayMember: member() } });
		expect(screen.getByText('This ticket is for Bea Rossi.')).toBeInTheDocument();
	});

	it('shows the badge when a person is needed', () => {
		render(TicketPersonSummary, { props: { dayMember: nobody } });
		expect(screen.getByText('Needs a person')).toBeInTheDocument();
	});
});
