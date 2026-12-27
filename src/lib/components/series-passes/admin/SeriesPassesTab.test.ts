import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import SeriesPassesTab from './SeriesPassesTab.svelte';
import type { SeriesPassAdminSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	seriespassadminListSeriesPasses: vi.fn(),
	seriespassadminDeleteSeriesPass: vi.fn(),
	eventadminticketsListTicketTiers: vi.fn()
}));
import { seriespassadminListSeriesPasses } from '$lib/api';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const NOW = Date.parse('2027-01-01T00:00:00Z');

function link(id: string, event_start: string, extra: Record<string, unknown> = {}) {
	return {
		id,
		event_id: `e-${id}`,
		tier_id: `t-${id}`,
		event_start,
		event_status: 'open',
		event_visibility: 'public',
		event_type: 'public',
		tier_purchasable_by: 'public',
		...extra
	};
}

function makePass(overrides: Record<string, unknown> = {}): SeriesPassAdminSchema {
	return {
		id: 'pass-1',
		name: 'Season',
		description: null,
		price: '30.00',
		pro_rata_discount: '0',
		currency: 'EUR',
		payment_method: 'online',
		purchasable_by: 'public',
		visibility: 'public',
		is_active: true,
		sales_start_at: null,
		sales_end_at: null,
		total_quantity: null,
		holder_count: 0,
		tier_links: [
			link('1', '2027-02-01T18:00:00Z'),
			link('2', '2027-03-01T18:00:00Z'),
			link('3', '2027-04-01T18:00:00Z')
		],
		...overrides
	} as unknown as SeriesPassAdminSchema;
}

function mockPasses(passes: SeriesPassAdminSchema[]) {
	vi.mocked(seriespassadminListSeriesPasses).mockResolvedValue({
		data: passes,
		error: undefined,
		response: { ok: true } as Response
	} as never);
}

function renderTab(extra: Record<string, unknown> = {}) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: SeriesPassesTab,
			componentProps: {
				seriesId: 'series-1',
				accessToken: 'tok',
				canEdit: true,
				upcomingEvents: [],
				now: NOW,
				...extra
			}
		}
	});
	return client;
}

describe('SeriesPassesTab setting warnings (#1314)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('shows a Warn (A3) inside the saved pass when the organization is restricted', async () => {
		mockPasses([makePass()]);
		renderTab({ organizationVisibility: 'private' });

		const list = await screen.findByTestId('series-pass-warnings-pass-1');
		await waitFor(() =>
			expect(within(list).getByText('Pass that most people cannot see')).toBeInTheDocument()
		);
		expect(within(list).queryByRole('link')).toBeNull();
	});

	it('shows E2 with a coverage action when fewer than two events are upcoming', async () => {
		mockPasses([makePass({ tier_links: [link('1', '2027-02-01T18:00:00Z')] })]);
		renderTab();

		const list = await screen.findByTestId('series-pass-warnings-pass-1');
		await waitFor(() =>
			expect(within(list).getByText('Fewer than two upcoming events')).toBeInTheDocument()
		);
		expect(
			within(list).getByRole('button', { name: 'Change coverage (Season)' })
		).toBeInTheDocument();
	});

	it('shows E4a as a dismissible Info', async () => {
		mockPasses([makePass({ pro_rata_discount: '30.00' })]);
		renderTab();

		const list = await screen.findByTestId('series-pass-warnings-pass-1');
		await waitFor(() =>
			expect(within(list).getByText('Discount can take off the whole price')).toBeInTheDocument()
		);
		expect(within(list).getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();
	});

	it('shows E5 (Warn) when a remaining covered event is a draft', async () => {
		mockPasses([
			makePass({
				tier_links: [
					link('1', '2027-02-01T18:00:00Z'),
					link('2', '2027-03-01T18:00:00Z', { event_status: 'draft' })
				]
			})
		]);
		renderTab();
		const list = await screen.findByTestId('series-pass-warnings-pass-1');
		await waitFor(() => expect(within(list).getByText('Pass cannot be bought now')).toBeVisible());
		expect(within(list).queryByRole('button', { name: /Dismiss/ })).toBeNull();
	});

	it('shows E6 (Info) when a covered event is private', async () => {
		mockPasses([
			makePass({
				tier_links: [
					link('1', '2027-02-01T18:00:00Z'),
					link('2', '2027-03-01T18:00:00Z', { event_visibility: 'private' })
				]
			})
		]);
		renderTab();
		const list = await screen.findByTestId('series-pass-warnings-pass-1');
		await waitFor(() => expect(within(list).getByText('Pass covers a hidden event')).toBeVisible());
		expect(within(list).getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();
	});

	it('shows E7 (Info) for a legacy link to a private event', async () => {
		mockPasses([
			makePass({
				tier_links: [
					link('1', '2027-02-01T18:00:00Z'),
					link('2', '2027-03-01T18:00:00Z', { event_type: 'private' })
				]
			})
		]);
		renderTab();
		const list = await screen.findByTestId('series-pass-warnings-pass-1');
		await waitFor(() =>
			expect(within(list).getByText('Linked event or tier has stricter access')).toBeVisible()
		);
	});

	it('shows no E5, E6 or E7 callout for old-shape links (fields absent)', async () => {
		const oldLink = (id: string, event_start: string) => ({
			id,
			event_id: `e-${id}`,
			tier_id: `t-${id}`,
			event_start
		});
		mockPasses([
			makePass({
				tier_links: [
					oldLink('1', '2027-02-01T18:00:00Z'),
					oldLink('2', '2027-03-01T18:00:00Z'),
					oldLink('3', '2027-04-01T18:00:00Z')
				]
			})
		]);
		renderTab();
		await screen.findByText('Season');
		expect(screen.queryByText('Pass cannot be bought now')).toBeNull();
		expect(screen.queryByText('Pass covers a hidden event')).toBeNull();
		expect(screen.queryByText('Linked event or tier has stricter access')).toBeNull();
	});

	it('shows no warning for a healthy pass with the optional props unset', async () => {
		mockPasses([makePass()]);
		renderTab();

		const list = await screen.findByTestId('series-pass-warnings-pass-1');
		expect(within(list).queryByRole('list')).toBeNull();
	});
});

describe('SeriesPassesTab load failure (#1345)', () => {
	beforeEach(() => vi.clearAllMocks());

	const failure = {
		data: undefined,
		error: { detail: 'boom' },
		response: { ok: false, status: 500 } as Response
	} as never;

	it('shows the error with a retry instead of the empty state, and retry loads the list', async () => {
		vi.mocked(seriespassadminListSeriesPasses).mockResolvedValue(failure);
		renderTab();

		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent('We could not load the season passes.');
		expect(screen.queryByText('No passes yet')).toBeNull();

		mockPasses([makePass()]);
		await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
		expect(await screen.findByText('Season')).toBeInTheDocument();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('keeps the focus on retry while it runs and after a failure, then moves it to the heading', async () => {
		vi.mocked(seriespassadminListSeriesPasses).mockResolvedValue(failure);
		renderTab();
		await screen.findByRole('alert');
		const button = screen.getByRole('button', { name: 'Retry' });
		const status = screen.getByRole('status');
		expect(status.textContent?.trim()).toBe('');

		let settle: (value: never) => void = () => undefined;
		vi.mocked(seriespassadminListSeriesPasses).mockReturnValue(
			new Promise((resolve) => (settle = resolve)) as never
		);
		await userEvent.click(button);
		expect(button).toHaveAttribute('aria-disabled', 'true');
		expect(button).toHaveFocus();
		// The load is announced, and the alert is a new one after the second failure.
		expect(screen.getByRole('status')).toBe(status); // the same region: only its text changes
		expect(status).toHaveTextContent(/loading/i);
		expect(screen.queryByRole('alert')).toBeNull();
		await userEvent.click(button);
		expect(seriespassadminListSeriesPasses).toHaveBeenCalledTimes(2);

		settle(failure as never);
		await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'false'));
		expect(button).toHaveFocus();
		expect(screen.getByRole('alert')).toBeInTheDocument();

		mockPasses([makePass()]);
		await userEvent.click(button);
		await screen.findByText('Season');
		await waitFor(() => expect(screen.getByRole('heading', { level: 2 })).toHaveFocus());
	});

	it('does not take the focus when the user moved it during the retry', async () => {
		vi.mocked(seriespassadminListSeriesPasses).mockResolvedValue(failure);
		renderTab();
		await screen.findByRole('alert');
		let settle: (value: never) => void = () => undefined;
		vi.mocked(seriespassadminListSeriesPasses).mockReturnValue(
			new Promise((resolve) => (settle = resolve)) as never
		);
		await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
		const newPass = screen.getByRole('button', { name: /new pass/i });
		newPass.focus();
		settle({ data: [makePass()], error: undefined, response: { ok: true } } as never);
		await screen.findByText('Season');
		await new Promise((r) => setTimeout(r, 20));
		expect(newPass).toHaveFocus();
	});

	it('keeps the list when a background refetch fails', async () => {
		mockPasses([makePass()]);
		const client = renderTab();
		await screen.findByText('Season');

		vi.mocked(seriespassadminListSeriesPasses).mockResolvedValue(failure);
		await client.refetchQueries();

		expect(seriespassadminListSeriesPasses).toHaveBeenCalledTimes(2);
		await waitFor(() => expect(client.getQueryCache().getAll()[0].state.status).toBe('error'));
		expect(screen.getByText('Season')).toBeInTheDocument();
		expect(screen.queryByText('We could not load the season passes.')).toBeNull();
	});
});

describe('SeriesPassesTab data freshness (#1314)', () => {
	it('refetches the passes when the tab mounts again, even within the global stale time', async () => {
		vi.clearAllMocks();
		mockPasses([]);
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
		});
		const mount = () =>
			render(QueryClientTestWrapper, {
				props: {
					client,
					component: SeriesPassesTab,
					componentProps: {
						seriesId: 'series-1',
						accessToken: 'tok',
						canEdit: true,
						upcomingEvents: [],
						now: NOW
					}
				}
			});
		const first = mount();
		await waitFor(() => expect(seriespassadminListSeriesPasses).toHaveBeenCalledTimes(1));
		first.unmount();
		mount();
		await waitFor(() => expect(seriespassadminListSeriesPasses).toHaveBeenCalledTimes(2));
	});
});
