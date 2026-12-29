import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import TicketsPage from './+page.svelte';
import {
	eventadminticketsConfirmTicketPayment,
	eventadminticketsGetTicket
} from '$lib/api/generated/sdk.gen';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventadminticketsConfirmTicketPayment: vi.fn(),
	eventadminticketsGetTicket: vi.fn()
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('svelte-sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() }
}));

const ticket = {
	id: 'ticket-1',
	status: 'pending',
	guest_name: 'Sam Guest',
	created_at: '2026-12-01T10:00:00Z',
	tier: {
		id: 'tier-1',
		name: 'Door',
		payment_method: 'offline',
		price_type: 'fixed',
		price: '10.00',
		currency: 'EUR'
	},
	user: { id: 'u1', first_name: 'Alex', last_name: 'Doe', display_name: 'Alex Doe' }
};

const data = {
	event: {
		id: 'evt-1',
		name: 'Party',
		start: '2027-01-17T18:00:00Z',
		waitlist_open: false,
		organization: { slug: 'org' }
	},
	organization: { id: 'org-1', name: 'Org', slug: 'org' },
	tickets: [ticket],
	filters: {},
	totalCount: 1,
	nextPage: null,
	previousPage: null,
	currentPage: 1,
	pageSize: 100,
	revenue: null,
	attributionBreakdown: null
};

async function confirmPayment(answer: boolean | Promise<never>): Promise<(next: unknown) => void> {
	vi.mocked(eventadminticketsConfirmTicketPayment).mockReturnValue(
		(typeof answer === 'boolean'
			? Promise.resolve({ data: { id: ticket.id, holder_banned: answer } })
			: answer) as never
	);
	const view = render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
			}),
			component: TicketsPage,
			componentProps: { data }
		}
	});
	const user = userEvent.setup();
	const [open] = await screen.findAllByRole('button', { name: /confirm payment/i });
	await user.click(open);
	await user.click(
		within(await screen.findByRole('dialog')).getByRole('button', { name: /confirm/i })
	);
	await waitFor(() => expect(eventadminticketsConfirmTicketPayment).toHaveBeenCalledOnce());
	return (next) => view.rerender({ componentProps: { data: next } });
}

describe('admin tickets page: banned holder warning', () => {
	beforeEach(() => vi.clearAllMocks());

	it('shows a warning that stays until closed when the holder is banned', async () => {
		await confirmPayment(true);

		await waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
		expect(toast.warning).toHaveBeenCalledWith(
			expect.stringMatching(/this person is banned from Org: keep the ticket/i),
			{ description: 'Alex Doe · Sam Guest', duration: Number.POSITIVE_INFINITY, closeButton: true }
		);
	});

	it('names the organization of the payment when the page changes before the answer', async () => {
		let respond!: (value: never) => void;
		const changeData = await confirmPayment(new Promise<never>((resolve) => (respond = resolve)));
		changeData({ ...data, organization: { ...data.organization, name: 'Other' } });
		respond({ data: { id: ticket.id, holder_banned: true } } as never);

		await waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
		expect(vi.mocked(toast.warning).mock.calls[0][0]).toContain('banned from Org:');
	});

	it('shows no warning when the holder is not banned', async () => {
		await confirmPayment(false);

		// The dialog closes in the same success handler that would raise the warning.
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		// The warning comes 200 ms late: wait longer, or this cannot fail.
		await new Promise((resolve) => setTimeout(resolve, 350));
		expect(toast.warning).not.toHaveBeenCalled();
	});
});

describe('admin tickets page: stored checkbox answers', () => {
	beforeEach(() => vi.clearAllMocks());

	it('reads the ticket of the row and shows its answers', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			data: {
				checkbox_answers: [
					{ scope: 'event', text: 'House rules.', required: true, accepted: true }
				],
				checkbox_answered_at: '2026-12-01T10:00:00Z'
			}
		} as never);
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: TicketsPage,
				componentProps: {
					data: { ...data, tickets: [{ ...ticket, has_checkbox_answers: true }] }
				}
			}
		});
		const user = userEvent.setup();

		const [more] = await screen.findAllByRole('button', { name: /more actions/i });
		await user.click(more);
		await user.click(await screen.findByText('Checkbox answers'));

		const dialog = await screen.findByRole('dialog', { name: 'Checkbox answers of Sam Guest' });
		expect(await within(dialog).findByText('House rules.')).toBeInTheDocument();
		expect(eventadminticketsGetTicket).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ path: { event_id: 'evt-1', ticket_id: 'ticket-1' } })
		);
	});
});

describe('admin tickets page: a ticket of another person', () => {
	beforeEach(() => vi.clearAllMocks());

	const person = { state: 'waiting', full_name: 'Kim Person' };
	const open = () => {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: TicketsPage,
				componentProps: {
					data: {
						...data,
						tickets: [
							{ ...ticket, status: 'active', day_member: person, has_checkbox_answers: true }
						]
					}
				}
			}
		});
		return userEvent.setup();
	};

	it('shows the ban warning for a check-in from the row', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			data: {
				...ticket,
				status: 'active',
				day_member: { ...person, informed: true, banned: true, name_check: false }
			}
		} as never);
		const user = open();

		const [checkIn] = await screen.findAllByRole('button', { name: /^check in$/i });
		await user.click(checkIn);

		const dialog = await screen.findByRole('dialog');
		expect(within(dialog).getByTestId('door-person-banned')).toBeInTheDocument();
		expect(within(dialog).queryByTestId('checkin-makes-member')).not.toBeInTheDocument();
	});

	it.each([
		['table', 0],
		['card list', 1]
	])('does not offer to rename the holder in the %s', async (_name, index) => {
		const user = open();
		const more = await screen.findAllByRole('button', { name: /more actions/i });
		expect(more).toHaveLength(2);
		await user.click(more[index]);
		// The menu is open: it has its other action.
		await screen.findByText('Checkbox answers');
		expect(screen.queryByText('Rename holder')).not.toBeInTheDocument();
	});
});
