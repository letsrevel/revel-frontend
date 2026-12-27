import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import DiscountCodeForm from './DiscountCodeForm.svelte';
import type { DiscountCodeSchema } from '$lib/api/generated/types.gen';

const { listEvents, listSeries, listTiers } = vi.hoisted(() => ({
	listEvents: vi.fn(),
	listSeries: vi.fn(),
	listTiers: vi.fn()
}));

vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdiscoveryListEvents: listEvents,
	eventseriesListEventSeries: listSeries,
	eventadminticketsListTicketTiers: listTiers
}));

const freeTier = { id: 't-free', name: 'Free', event_id: 'ev-1', payment_method: 'free' };
const paidTier = {
	id: 't-paid',
	name: 'GA',
	event_id: 'ev-1',
	payment_method: 'online',
	price_type: 'fixed',
	currency: 'EUR'
};

function existing(overrides: Partial<DiscountCodeSchema> = {}): DiscountCodeSchema {
	return {
		id: 'dc-1',
		code: 'SUMMER25',
		discount_type: 'percentage',
		discount_value: '20',
		event_ids: ['ev-1'],
		series_ids: [],
		tier_ids: [],
		...overrides
	} as DiscountCodeSchema;
}

function renderForm(
	existingCode: DiscountCodeSchema | null,
	{
		client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
		onSubmit = vi.fn()
	} = {}
) {
	return render(QueryClientTestWrapper, {
		props: {
			client,
			component: DiscountCodeForm,
			componentProps: { organizationId: 'org-1', existingCode, onSubmit }
		}
	});
}

/** A client that serves a remount from the cache, without a refetch. */
const cachingClient = () =>
	new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

const list = () => screen.queryByTestId('discount-warning-list');

describe('DiscountCodeForm admin warnings (#1314)', () => {
	beforeEach(() => {
		localStorage.clear();
		listEvents.mockReset().mockResolvedValue({
			data: { results: [{ id: 'ev-1', name: 'Summer Party' }] },
			error: undefined
		});
		listSeries.mockReset().mockResolvedValue({
			data: { results: [{ id: 'se-1', name: 'Season' }] },
			error: undefined
		});
		listTiers.mockReset();
	});

	it('warns when only free tiers are in scope (G1a)', async () => {
		listTiers.mockResolvedValue({ data: { results: [freeTier] }, error: undefined });
		renderForm(existing());
		await waitFor(() => expect(list()).toHaveTextContent(/./));
		expect(list()?.querySelectorAll('li')).toHaveLength(1);
		expect(list()).toHaveTextContent('free');
	});

	it('stays silent while the tiers load, and announces nothing', async () => {
		listTiers.mockReturnValue(new Promise(() => undefined));
		renderForm(existing());
		await waitFor(() => expect(listTiers).toHaveBeenCalled());
		expect(list()?.querySelectorAll('li') ?? []).toHaveLength(0);
		expect(list()?.parentElement?.querySelector('[role="status"]')).toHaveTextContent('');
	});

	it('stays silent when a paid tier is in scope', async () => {
		listTiers.mockResolvedValue({ data: { results: [freeTier, paidTier] }, error: undefined });
		renderForm(existing());
		await waitFor(() => expect(listTiers).toHaveBeenCalled());
		await new Promise((r) => setTimeout(r, 50));
		expect(list()?.querySelectorAll('li') ?? []).toHaveLength(0);
	});

	it('stays silent when the tiers of one event failed to load (incomplete scope)', async () => {
		listTiers
			.mockResolvedValueOnce({ data: { results: [freeTier] }, error: undefined })
			.mockResolvedValueOnce({ data: undefined, error: { detail: 'boom' } });
		renderForm(existing({ event_ids: ['ev-1', 'ev-2'] }));
		await waitFor(() => expect(listTiers).toHaveBeenCalledTimes(2));
		await new Promise((r) => setTimeout(r, 50));
		expect(list()?.querySelectorAll('li') ?? []).toHaveLength(0);
	});

	it('stays silent when an event has more tiers than one page', async () => {
		listTiers.mockResolvedValue({
			data: { results: [freeTier], next: 'http://x/?page=2' },
			error: undefined
		});
		renderForm(existing());
		await waitFor(() => expect(listTiers).toHaveBeenCalled());
		await new Promise((r) => setTimeout(r, 50));
		expect(list()?.querySelectorAll('li') ?? []).toHaveLength(0);
	});

	it('stays silent on a cache hit of an incomplete tier scope (remount, no refetch)', async () => {
		const client = cachingClient();
		const mount = () => renderForm(existing(), { client });
		listTiers.mockResolvedValue({
			data: { results: [freeTier], next: 'http://x/?page=2' },
			error: undefined
		});
		const first = mount();
		await waitFor(() => expect(listTiers).toHaveBeenCalledTimes(1));
		await new Promise((r) => setTimeout(r, 50));
		first.unmount();
		// The second mount reads the cached (incomplete) entry: no refetch, and the
		// incomplete flag must come back with it.
		mount();
		await new Promise((r) => setTimeout(r, 50));
		expect(listTiers).toHaveBeenCalledTimes(1);
		expect(list()?.querySelectorAll('li') ?? []).toHaveLength(0);
	});

	it('warns on a cache hit of a complete free-only tier scope (remount, no refetch)', async () => {
		const client = cachingClient();
		listTiers.mockResolvedValue({ data: { results: [freeTier] }, error: undefined });
		const first = renderForm(existing(), { client });
		await waitFor(() => expect(list()?.querySelectorAll('li')).toHaveLength(1));
		first.unmount();
		renderForm(existing(), { client });
		await waitFor(() => expect(list()?.querySelectorAll('li')).toHaveLength(1));
		expect(listTiers).toHaveBeenCalledTimes(1);
	});

	it('stays silent when a series is selected', async () => {
		listTiers.mockResolvedValue({ data: { results: [freeTier] }, error: undefined });
		renderForm(existing({ series_ids: ['se-1'] }));
		await waitFor(() => expect(listTiers).toHaveBeenCalled());
		await new Promise((r) => setTimeout(r, 50));
		expect(list()?.querySelectorAll('li') ?? []).toHaveLength(0);
	});

	it('warns about an unused currency and links to the currency field (G1b)', async () => {
		listTiers.mockResolvedValue({ data: { results: [paidTier] }, error: undefined });
		renderForm(existing({ discount_type: 'fixed_amount', currency: 'USD' }));
		await waitFor(() => expect(list()?.querySelectorAll('li')).toHaveLength(1));
		const fix = screen.getByRole('link', { name: 'Change the currency' });
		expect(fix).toBeInTheDocument();
		expect(document.getElementById('currency')).not.toBeNull();
	});

	it('shows no warning on create until an event with free tiers is selected', async () => {
		listTiers.mockResolvedValue({ data: { results: [freeTier] }, error: undefined });
		renderForm(null);
		await new Promise((r) => setTimeout(r, 50));
		expect(list()?.querySelectorAll('li') ?? []).toHaveLength(0);

		await fireEvent.click(screen.getByRole('button', { name: /events/i }));
		await fireEvent.click(await screen.findByRole('checkbox', { name: /Summer Party/ }));
		await waitFor(() => expect(list()?.querySelectorAll('li')).toHaveLength(1));
		// Create mode: a Warn has no dismiss button.
		expect(screen.queryByRole('button', { name: /^Dismiss:/ })).toBeNull();
	});
});

describe('DiscountCodeForm tier scope pruning (#1340)', () => {
	beforeEach(() => {
		localStorage.clear();
		listEvents.mockReset().mockResolvedValue({ data: { results: [] }, error: undefined });
		listSeries.mockReset().mockResolvedValue({ data: { results: [] }, error: undefined });
		listTiers.mockReset();
	});

	/** Waits for the tiers to load, saves without touching the scope, returns the sent tier ids. */
	async function savedTierIds(code: DiscountCodeSchema): Promise<string[]> {
		const onSubmit = vi.fn();
		renderForm(code, { onSubmit });
		await screen.findByRole('checkbox', { name: /Free/ });
		await fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
		return onSubmit.mock.calls[0][0].tier_ids;
	}

	it('keeps a selected tier that is on a page that did not load', async () => {
		listTiers.mockResolvedValue({
			data: { results: [freeTier], next: 'http://x/?page=2' },
			error: undefined
		});
		const ids = await savedTierIds(existing({ tier_ids: ['t-free', 't-page-2'] }));
		expect(ids).toEqual(['t-free', 't-page-2']);
	});

	it('keeps a selected tier of an event whose tiers failed to load', async () => {
		listTiers
			.mockResolvedValueOnce({ data: { results: [freeTier] }, error: undefined })
			.mockResolvedValueOnce({ data: undefined, error: { detail: 'boom' } });
		const ids = await savedTierIds(
			existing({ event_ids: ['ev-1', 'ev-2'], tier_ids: ['t-free', 't-ev-2'] })
		);
		expect(ids).toEqual(['t-free', 't-ev-2']);
	});

	describe('when an event is deselected after a partial load', () => {
		const partial = { data: { results: [], next: 'http://x/?page=2' }, error: undefined };

		/** Deselects "Summer Party" (ev-1) once the tiers loaded, saves, returns the sent scope. */
		async function savedAfterDeselect(code: DiscountCodeSchema) {
			listEvents.mockResolvedValue({
				data: {
					results: [
						{ id: 'ev-1', name: 'Summer Party', start: '2099-01-01T10:00:00Z' },
						{ id: 'ev-2', name: 'Winter Party', start: '2099-12-01T10:00:00Z' }
					]
				},
				error: undefined
			});
			const onSubmit = vi.fn();
			renderForm(code, { onSubmit });
			await waitFor(() => expect(listTiers).toHaveBeenCalledTimes(code.event_ids?.length ?? 0));
			await new Promise((r) => setTimeout(r, 50));
			// The event comes first; a tier below it can also name its event.
			await fireEvent.click(screen.getAllByRole('checkbox', { name: /Summer Party/ })[0]);
			await fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
			await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
			const { event_ids, tier_ids } = onSubmit.mock.calls[0][0];
			return { event_ids, tier_ids };
		}

		it('drops its tiers that did not load, for the last event', async () => {
			listTiers.mockResolvedValue({ ...partial, data: { ...partial.data, results: [freeTier] } });
			const saved = await savedAfterDeselect(existing({ tier_ids: ['t-free', 't-page-2'] }));
			expect(saved.tier_ids).toEqual([]);
		});

		it('drops its tiers that did not load, also while another event is partial', async () => {
			listTiers.mockResolvedValue(partial);
			const saved = await savedAfterDeselect(
				existing({ event_ids: ['ev-1', 'ev-2'], tier_ids: ['t-page-2'] })
			);
			expect(saved).toEqual({ event_ids: ['ev-2'], tier_ids: [] });
		});

		it('keeps the unloaded tier of another event when its own tiers all loaded', async () => {
			listTiers
				.mockResolvedValueOnce({ data: { results: [freeTier] }, error: undefined })
				.mockResolvedValue(partial);
			const saved = await savedAfterDeselect(
				existing({ event_ids: ['ev-1', 'ev-2'], tier_ids: ['t-free', 't-ev-2'] })
			);
			expect(saved).toEqual({ event_ids: ['ev-2'], tier_ids: ['t-ev-2'] });
		});
	});

	it('keeps the tiers and the currency of event A when B is deselected while its tiers load', async () => {
		listEvents.mockResolvedValue({
			data: {
				results: [
					{ id: 'ev-1', name: 'Summer Party', start: '2099-01-01T10:00:00Z' },
					{ id: 'ev-2', name: 'Winter Party', start: '2099-12-01T10:00:00Z' }
				]
			},
			error: undefined
		});
		const usdTier = { ...paidTier, id: 't-usd', name: 'Dollar tier', currency: 'USD' };
		listTiers.mockResolvedValueOnce({ data: { results: [usdTier] }, error: undefined });
		const onSubmit = vi.fn();
		renderForm(existing({ discount_type: 'fixed_amount', currency: 'USD', tier_ids: ['t-usd'] }), {
			onSubmit
		});
		await screen.findByRole('checkbox', { name: /Dollar tier/ });
		expect(document.getElementById('currency')).toBeNull();

		listTiers.mockReturnValue(new Promise(() => undefined)); // the next load never ends
		const winter = screen.getByRole('checkbox', { name: /Winter Party/ });
		await fireEvent.click(winter);
		await waitFor(() => expect(listTiers).toHaveBeenCalledTimes(2));
		await fireEvent.click(winter);

		// The currency still comes from the tier: no separate field.
		expect(document.getElementById('currency')).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
		expect(onSubmit.mock.calls[0][0]).toMatchObject({ event_ids: ['ev-1'], tier_ids: ['t-usd'] });
	});

	describe('when an event is deselected before the tiers loaded', () => {
		const winterTier = { ...paidTier, id: 't-winter', name: 'Winter GA', event_id: 'ev-2' };
		const partialWinter = {
			data: { results: [winterTier], next: 'http://x/?page=2' },
			error: undefined
		};

		/** Deselects "Summer Party" (ev-1) during the first load, waits for the tiers of ev-2, saves. */
		async function savedAfterEarlyDeselect(tierIds: string[], client?: QueryClient) {
			listEvents.mockResolvedValue({
				data: {
					results: [
						{ id: 'ev-1', name: 'Summer Party', start: '2099-01-01T10:00:00Z' },
						{ id: 'ev-2', name: 'Winter Party', start: '2099-12-01T10:00:00Z' }
					]
				},
				error: undefined
			});
			const onSubmit = vi.fn();
			renderForm(existing({ event_ids: ['ev-1', 'ev-2'], tier_ids: tierIds }), {
				client,
				onSubmit
			});
			await fireEvent.click(await screen.findByRole('checkbox', { name: /Summer Party/ }));
			await screen.findByRole('checkbox', { name: /Winter GA/ });
			await fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
			await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
			const { event_ids, tier_ids } = onSubmit.mock.calls[0][0];
			return { event_ids, tier_ids };
		}

		const neverEnds = new Promise(() => undefined);

		it('drops its tier, also when the next load is partial', async () => {
			listTiers.mockReturnValueOnce(neverEnds).mockResolvedValue(partialWinter);
			const saved = await savedAfterEarlyDeselect(['t-summer', 't-winter']);
			expect(saved).toEqual({ event_ids: ['ev-2'], tier_ids: ['t-winter'] });
		});

		it('drops its tier when the next load fails and its retry is partial', async () => {
			listTiers
				.mockReturnValueOnce(neverEnds)
				.mockRejectedValueOnce(new Error('network'))
				.mockResolvedValue(partialWinter);
			const client = new QueryClient({
				defaultOptions: { queries: { retry: 1, retryDelay: 1 } }
			});
			const saved = await savedAfterEarlyDeselect(['t-summer', 't-winter'], client);
			expect(listTiers).toHaveBeenCalledTimes(3);
			expect(saved).toEqual({ event_ids: ['ev-2'], tier_ids: ['t-winter'] });
		});
	});

	it('prunes an orphan tier after a complete load', async () => {
		listTiers.mockResolvedValue({ data: { results: [freeTier] }, error: undefined });
		const ids = await savedTierIds(existing({ tier_ids: ['t-free', 't-gone'] }));
		expect(ids).toEqual(['t-free']);
	});
});
