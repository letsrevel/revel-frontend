import { render, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import AdminCancelTicketDialog from './AdminCancelTicketDialog.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';

const eventadminticketsTicketRefundContext = vi.hoisted(() => vi.fn());
const eventadminticketsCancelTicket = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventadminticketsTicketRefundContext,
	eventadminticketsCancelTicket
}));

const CONTEXT = {
	payment_method: 'online',
	amount_paid: '20.00',
	currency: 'EUR',
	total_refunded: '0.00',
	total_pending: '0.00',
	remaining_refundable: '20.00',
	policy_suggested_amount: '10.00',
	refunds: []
};

function renderDialog(props: Record<string, unknown> = {}) {
	const onClose = vi.fn();
	const onCancelled = vi.fn();
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
	});
	render(QueryClientTestWrapper, {
		props: {
			client: queryClient,
			component: AdminCancelTicketDialog,
			componentProps: {
				open: true,
				eventId: 'ev-1',
				ticketId: 'tick-1',
				accessToken: 'tok',
				onClose,
				onCancelled,
				...props
			}
		}
	});
	return { onClose, onCancelled };
}

describe('AdminCancelTicketDialog', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		eventadminticketsTicketRefundContext.mockResolvedValue({ data: CONTEXT, error: undefined });
	});

	it('warns that the whole group is cancelled and refunded, only for a group ticket', async () => {
		renderDialog({ groupSize: 4 });
		const notice = await screen.findByTestId('group-cancel-notice');
		expect(notice).toHaveTextContent('4');
		expect(await screen.findByText('The refund is for the whole group.')).toBeInTheDocument();
	});

	it('shows no group notice for a single ticket', async () => {
		renderDialog();
		await screen.findByLabelText('Also refund the attendee');
		expect(screen.queryByTestId('group-cancel-notice')).not.toBeInTheDocument();
		expect(screen.queryByText('The refund is for the whole group.')).not.toBeInTheDocument();
	});

	it('cancels without a refund by default (null body)', async () => {
		const user = userEvent.setup();
		eventadminticketsCancelTicket.mockResolvedValue({ data: { id: 'tick-1' }, error: undefined });
		const { onCancelled, onClose } = renderDialog();
		// Wait for the refund section so the submit reflects the loaded context.
		await screen.findByLabelText('Also refund the attendee');
		await user.click(screen.getByRole('button', { name: 'Cancel Ticket' }));
		await waitFor(() => expect(onCancelled).toHaveBeenCalled());
		expect(eventadminticketsCancelTicket).toHaveBeenCalledWith(
			expect.objectContaining({
				path: { event_id: 'ev-1', ticket_id: 'tick-1' },
				body: null
			})
		);
		expect(onClose).toHaveBeenCalled();
	});

	it('sends the refund amount when opted in, prefilled from the policy suggestion', async () => {
		const user = userEvent.setup();
		eventadminticketsCancelTicket.mockResolvedValue({ data: { id: 'tick-1' }, error: undefined });
		renderDialog();
		await user.click(await screen.findByLabelText('Also refund the attendee'));
		await user.click(screen.getByRole('button', { name: 'Cancel Ticket' }));
		await waitFor(() =>
			expect(eventadminticketsCancelTicket).toHaveBeenCalledWith(
				expect.objectContaining({ body: { refund_amount: '10.00' } })
			)
		);
	});

	it('blocks a refund amount above the remaining refundable', async () => {
		const user = userEvent.setup();
		renderDialog();
		await user.click(await screen.findByLabelText('Also refund the attendee'));
		const input = screen.getByLabelText('Refund amount');
		await user.clear(input);
		await user.type(input, '999');
		expect(await screen.findByRole('alert')).toHaveTextContent(
			'Enter an amount above 0 and no more than €20.00.'
		);
		expect(screen.getByRole('button', { name: 'Cancel Ticket' })).toBeDisabled();
		expect(eventadminticketsCancelTicket).not.toHaveBeenCalled();
	});

	it('shows an error with retry when the refund context fails to load', async () => {
		eventadminticketsTicketRefundContext.mockResolvedValue({
			data: undefined,
			error: { detail: 'boom' },
			response: { status: 500 }
		});
		renderDialog();
		// The refund section can't render without the context — the dialog says
		// so instead of silently offering a refundless cancel.
		expect(await screen.findByText('Could not load the payment details.')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
		// …and the cancel stays blocked, so the refund option can't be skipped.
		expect(screen.getByRole('button', { name: 'Cancel Ticket' })).toBeDisabled();
	});

	it('maps a 402 to the insufficient-balance copy and stays open', async () => {
		const user = userEvent.setup();
		eventadminticketsCancelTicket.mockResolvedValue({
			data: undefined,
			error: { detail: 'balance_insufficient' },
			response: { status: 402 }
		});
		const { onCancelled, onClose } = renderDialog();
		await user.click(await screen.findByLabelText('Also refund the attendee'));
		await user.click(screen.getByRole('button', { name: 'Cancel Ticket' }));
		expect(
			await screen.findByText(
				"Your available Stripe balance can't cover this refund. Top up your balance in Stripe, then try again."
			)
		).toBeInTheDocument();
		expect(onCancelled).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
	});

	it('offers a RECORDED partial refund for an offline ticket (#960)', async () => {
		const user = userEvent.setup();
		eventadminticketsTicketRefundContext.mockResolvedValue({
			data: {
				...CONTEXT,
				payment_method: 'at_the_door',
				policy_suggested_amount: null
			},
			error: undefined
		});
		eventadminticketsCancelTicket.mockResolvedValue({ data: { id: 'tick-1' }, error: undefined });
		const { onCancelled } = renderDialog();
		// The copy says the organizer returns the money — no payment is moved.
		await user.click(await screen.findByLabelText('Record a refund'));
		expect(screen.queryByLabelText('Also refund the attendee')).not.toBeInTheDocument();
		expect(
			screen.getByText(
				'You return the money to the attendee yourself — no payment is moved. Up to €20.00 was collected.'
			)
		).toBeInTheDocument();
		// Prefilled with the full collected amount; a partial amount is allowed.
		const input = screen.getByLabelText('Refund amount');
		expect(input).toHaveValue(20);
		await user.clear(input);
		await user.type(input, '7.5');
		await user.click(screen.getByRole('button', { name: 'Cancel Ticket' }));
		await waitFor(() => expect(onCancelled).toHaveBeenCalled());
		expect(eventadminticketsCancelTicket).toHaveBeenCalledWith(
			expect.objectContaining({ body: { refund_amount: '7.50' } })
		);
	});

	it('explains that an offline cancel without a refund keeps the revenue', async () => {
		eventadminticketsTicketRefundContext.mockResolvedValue({
			data: { ...CONTEXT, payment_method: 'offline' },
			error: undefined
		});
		renderDialog();
		expect(
			await screen.findByText(
				'No refund will be recorded. The amount collected stays in your revenue.'
			)
		).toBeInTheDocument();
	});
});
