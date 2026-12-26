import { render, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import BoxOfficeSellPanel from './BoxOfficeSellPanel.svelte';
import {
	eventadminseatingBoxOfficeSell,
	eventadminticketsListTicketTiers,
	eventpublicseatingGetAvailability,
	eventpublicseatingGetChart
} from '$lib/api/generated/sdk.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventadminseatingBoxOfficeSell: vi.fn(),
	eventadminticketsListTicketTiers: vi.fn(),
	eventpublicseatingGetAvailability: vi.fn(),
	eventpublicseatingGetChart: vi.fn()
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const chart = {
	venue_id: 'venue-1',
	venue_name: 'Hall',
	updated_at: '2026-12-01T00:00:00Z',
	price_categories: [],
	sectors: [
		{
			id: 'sec-1',
			name: 'Stalls',
			kind: 'seated',
			display_order: 0,
			seats: [
				{ id: 's1', label: 'A1', row_label: 'A', row_order: 0, number: 1, adjacency_index: 0 }
			]
		}
	]
};
const tier = {
	id: 'tier-1',
	name: 'Door',
	seat_assignment_mode: 'user_choice',
	price: '10.00',
	currency: 'EUR'
};

function sold(holderBanned: boolean): never {
	return {
		data: {
			id: 't1',
			holder_banned: holderBanned,
			seat: { label: 'A1' },
			tier,
			price_paid: '10.00',
			user: { first_name: 'Ada', last_name: 'Lovelace' }
		},
		response: { status: 200 }
	} as never;
}

async function sell(): Promise<(organizationName: string) => void> {
	const view = render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
			}),
			component: BoxOfficeSellPanel,
			componentProps: { eventId: 'evt-1', accessToken: 'tok', organizationName: 'Night Club' }
		}
	});
	const user = userEvent.setup();
	await user.click(await screen.findByRole('radio', { name: /A1/ }));
	await user.selectOptions(screen.getByRole('combobox'), 'tier-1');
	await user.type(screen.getByRole('textbox', { name: /email/i }), 'ada@example.com');
	await user.click(screen.getByRole('button', { name: /issue|sell/i }));
	return (organizationName) =>
		view.rerender({
			componentProps: { eventId: 'evt-1', accessToken: 'tok', organizationName }
		});
}

/** Longer than the 200 ms delay of the warning. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 350));

describe('BoxOfficeSellPanel sale result', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(eventpublicseatingGetChart).mockResolvedValue({
			data: chart,
			response: { status: 200 }
		} as never);
		vi.mocked(eventpublicseatingGetAvailability).mockResolvedValue({
			data: { seats: {}, standing: {}, my_holds: [], my_holds_expire_at: null }
		} as never);
		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
			data: { results: [tier] }
		} as never);
	});

	it('warns instead of the success toast for a banned buyer, and keeps the result box', async () => {
		vi.mocked(eventadminseatingBoxOfficeSell).mockResolvedValue(sold(true));
		await sell();

		await waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
		expect(toast.warning).toHaveBeenCalledWith(
			'Ticket sold. This person is banned from Night Club: keep the ticket, or cancel it.',
			{ description: 'Ada Lovelace', duration: Number.POSITIVE_INFINITY, closeButton: true }
		);
		expect(toast.success).not.toHaveBeenCalled();
		const result = screen.getByRole('status');
		expect(result).toHaveTextContent('Ada Lovelace');
		expect(result).toHaveFocus();
	});

	it('reports success without a warning for a buyer who is not banned', async () => {
		vi.mocked(eventadminseatingBoxOfficeSell).mockResolvedValue(sold(false));
		await sell();

		await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
		await settle();
		expect(toast.warning).not.toHaveBeenCalled();
	});

	it('says that the ticket was not sold, with the reason of the backend', async () => {
		vi.mocked(eventadminseatingBoxOfficeSell).mockResolvedValue({
			error: { detail: 'This event is cancelled.' },
			response: { status: 400 }
		} as never);
		await sell();

		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledExactlyOnceWith('The ticket was not sold', {
				description: 'This event is cancelled.'
			})
		);
		expect(screen.queryByRole('status')).not.toBeInTheDocument();
		expect(toast.success).not.toHaveBeenCalled();
		await waitFor(() => expect(eventpublicseatingGetAvailability).toHaveBeenCalledTimes(2));
	});

	it.each([
		['a server failure', { error: { detail: 'Oops' }, response: { status: 502 } }],
		['a lost response', { error: new TypeError('Failed to fetch') }]
	])('after %s, asks staff to check and keeps the form', async (_case, answer) => {
		vi.mocked(eventadminseatingBoxOfficeSell).mockResolvedValue(answer as never);
		await sell();

		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledExactlyOnceWith(
				'We got no clear answer from the server. Reload the page and check whether this was saved before you try again.'
			)
		);
		// A refetch during an outage would replace the form with a load error.
		expect(eventpublicseatingGetAvailability).toHaveBeenCalledOnce();
		expect(screen.getByRole('textbox', { name: /email/i })).toHaveValue('ada@example.com');
	});

	it('names the organization of the sale when it changes before the answer', async () => {
		let respond!: (value: never) => void;
		vi.mocked(eventadminseatingBoxOfficeSell).mockReturnValue(
			new Promise<never>((resolve) => (respond = resolve)) as never
		);
		const changeOrganization = await sell();
		await waitFor(() => expect(eventadminseatingBoxOfficeSell).toHaveBeenCalledOnce());
		changeOrganization('Other');
		respond(sold(true));

		await waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
		expect(vi.mocked(toast.warning).mock.calls[0][0]).toContain('banned from Night Club:');
	});
});
