import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import SeriesPassCoverageDialog from './SeriesPassCoverageDialog.svelte';
import type {
	EventInListSchema,
	SeriesPassAdminSchema,
	TicketTierDetailSchema
} from '$lib/api/generated/types.gen';

vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	eventadminticketsListTicketTiers: vi.fn(),
	seriespassadminAddSeriesPassTierLinks: vi.fn(),
	seriespassadminRemoveSeriesPassTierLink: vi.fn()
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { eventadminticketsListTicketTiers, seriespassadminAddSeriesPassTierLinks } from '$lib/api';

const event = {
	id: 'evt-2',
	name: 'Week 2',
	start: '2027-01-17T18:00:00Z',
	status: 'open'
} as EventInListSchema;
const pass = {
	id: 'pass-1',
	name: 'Season',
	currency: 'EUR',
	purchasable_by: 'members',
	tier_links: []
} as unknown as SeriesPassAdminSchema;

describe('SeriesPassCoverageDialog — stricter-tier 400 (#1172)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
			data: {
				results: [
					{
						id: 'tier-a',
						name: 'Members',
						price: '5.00',
						currency: 'EUR',
						seat_assignment_mode: 'none',
						price_type: 'fixed',
						purchasable_by: 'members',
						restricted_to_membership_tiers: []
					} as unknown as TicketTierDetailSchema
				]
			},
			error: undefined,
			response: { ok: true } as Response
		} as never);
	});

	it('does not pre-select an event that is not open (#1345)', async () => {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				component: SeriesPassCoverageDialog,
				componentProps: {
					seriesId: 'series-1',
					pass,
					accessToken: 'tok',
					upcomingEvents: [event, { ...event, id: 'evt-3', name: 'Week 3', status: 'draft' }],
					onClose: vi.fn()
				}
			}
		});
		await waitFor(() => expect(screen.getByRole('checkbox', { name: /Week 2/ })).toBeChecked());
		expect(screen.getByRole('checkbox', { name: /Week 3/ })).toBeEnabled();
		expect(screen.getByRole('checkbox', { name: /Week 3/ })).not.toBeChecked();
	});

	it('shows the server refusal inline next to the tier controls instead of a toast', async () => {
		const message =
			"This tier's purchase rule is stricter than the pass's, so the pass cannot cover it.";
		vi.mocked(seriespassadminAddSeriesPassTierLinks).mockResolvedValue({
			data: undefined,
			error: { errors: { tier: [message] } },
			response: { ok: false, status: 400 } as Response
		} as never);
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({
					defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
				}),
				component: SeriesPassCoverageDialog,
				componentProps: {
					seriesId: 'series-1',
					pass,
					accessToken: 'tok',
					upcomingEvents: [event],
					onClose: vi.fn()
				}
			}
		});

		await userEvent.click(await screen.findByRole('button', { name: /extend coverage \(1\)/i }));

		const alert = await screen.findByTestId('pass-tier-error');
		expect(alert).toHaveTextContent(message);
		expect(alert).toHaveAttribute('role', 'alert');
	});

	function renderDialog() {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({
					defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
				}),
				component: SeriesPassCoverageDialog,
				componentProps: {
					seriesId: 'series-1',
					pass,
					accessToken: 'tok',
					upcomingEvents: [event],
					onClose: vi.fn()
				}
			}
		});
	}

	it('prefixes each of several field errors with the event it applies to', async () => {
		vi.mocked(seriespassadminAddSeriesPassTierLinks).mockResolvedValue({
			data: undefined,
			error: { errors: { 'payload.0.tier': ['Too strict.'], 'payload.0.event': ['Past event.'] } },
			response: { ok: false, status: 400 } as Response
		} as never);
		renderDialog();

		await userEvent.click(await screen.findByRole('button', { name: /extend coverage \(1\)/i }));

		const alert = await screen.findByTestId('pass-tier-error');
		expect(alert).toHaveTextContent('Week 2: Too strict. Week 2: Past event.');
	});

	it('clears the refusal as soon as the picks change', async () => {
		vi.mocked(seriespassadminAddSeriesPassTierLinks).mockResolvedValue({
			data: undefined,
			error: { errors: { tier: ['Too strict.'] } },
			response: { ok: false, status: 400 } as Response
		} as never);
		renderDialog();

		await userEvent.click(await screen.findByRole('button', { name: /extend coverage \(1\)/i }));
		await screen.findByTestId('pass-tier-error');

		await userEvent.click(screen.getByRole('checkbox'));
		expect(screen.queryByTestId('pass-tier-error')).not.toBeInTheDocument();
	});
});
