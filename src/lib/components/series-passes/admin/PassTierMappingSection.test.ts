import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import PassTierMappingSection from './PassTierMappingSection.svelte';
import type { EventInListSchema, TicketTierDetailSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	eventadminticketsListTicketTiers: vi.fn()
}));
import { eventadminticketsListTicketTiers } from '$lib/api';

const event = {
	id: 'evt-1',
	name: 'Week 1',
	start: '2027-01-10T18:00:00Z',
	status: 'open'
} as EventInListSchema;

function tier(id: string, purchasable_by: string, extra: Record<string, unknown> = {}) {
	return {
		id,
		name: `Tier ${id}`,
		price: '10.00',
		currency: 'EUR',
		seat_assignment_mode: 'none',
		price_type: 'fixed',
		purchasable_by,
		restricted_to_membership_tiers: [],
		...extra
	} as unknown as TicketTierDetailSchema;
}

function mockTiers(tiers: TicketTierDetailSchema[]) {
	vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
		data: { results: tiers },
		error: undefined,
		response: { ok: true } as Response
	} as never);
}

function renderSection(
	passPurchasableBy: string,
	selections: Record<string, string | null | undefined> = {},
	extra: Record<string, unknown> = {}
) {
	const onSelectionsChange = vi.fn();
	render(QueryClientTestWrapper, {
		props: {
			// A client that retries, as in the app: the section itself turns that off.
			client: new QueryClient({ defaultOptions: { queries: { retry: 2, retryDelay: 0 } } }),
			component: PassTierMappingSection,
			componentProps: {
				events: [event],
				accessToken: 'tok',
				currency: 'EUR',
				passPurchasableBy,
				selections,
				onSelectionsChange,
				...extra
			}
		}
	});
	return { onSelectionsChange };
}

describe('PassTierMappingSection — stricter-tier compatibility (BE #1332/#1344)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('never defaults to a tier stricter than the pass, even when it is listed first', async () => {
		mockTiers([tier('members-only', 'members'), tier('open', 'public')]);
		const { onSelectionsChange } = renderSection('public');

		await waitFor(() => expect(onSelectionsChange).toHaveBeenCalled());
		expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'open' });
	});

	it('disables stricter tiers in the select and says why', async () => {
		mockTiers([tier('members-only', 'members'), tier('open', 'public')]);
		renderSection('public', { 'evt-1': 'open' });

		const select = await screen.findByLabelText(/Tier for Week 1/);
		const strict = Array.from((select as HTMLSelectElement).options).find(
			(o) => o.value === 'members-only'
		);
		expect(strict).toBeDisabled();
		expect(strict?.textContent).toMatch(/unavailable: stricter purchase rule/);
		const open = Array.from((select as HTMLSelectElement).options).find((o) => o.value === 'open');
		expect(open).not.toBeDisabled();
		expect(screen.getByText(/Tiers marked unavailable are stricter than this pass/)).toBeVisible();
	});

	it('treats a tier restricted to membership tiers as stricter', async () => {
		mockTiers([
			tier('restricted', 'public', {
				restricted_to_membership_tiers: [{ id: 'mt', name: 'Gold' }]
			}),
			tier('open', 'public')
		]);
		const { onSelectionsChange } = renderSection('public');

		await waitFor(() => expect(onSelectionsChange).toHaveBeenCalled());
		expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'open' });
	});

	it('never offers a group tier (people_per_ticket > 1)', async () => {
		mockTiers([tier('grp', 'public', { people_per_ticket: 4 }), tier('solo', 'public')]);
		const { onSelectionsChange } = renderSection('public');
		await waitFor(() => expect(onSelectionsChange).toHaveBeenCalled());
		expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'solo' });
	});

	it('allows a non_members tier under a non_members pass', async () => {
		mockTiers([tier('nm', 'non_members')]);
		const nonMembersPass = renderSection('non_members');
		await waitFor(() => expect(nonMembersPass.onSelectionsChange).toHaveBeenCalled());
		expect(nonMembersPass.onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'nm' });
	});

	it('offers no coverage and explains when every tier is stricter', async () => {
		mockTiers([tier('members-only', 'members'), tier('nm', 'non_members')]);
		const { onSelectionsChange } = renderSection('public');

		expect(await screen.findByTestId('pass-no-compatible-tier')).toHaveTextContent(
			'stricter purchase rule than the pass'
		);
		expect(screen.getByRole('checkbox')).toBeDisabled();
		expect(onSelectionsChange).not.toHaveBeenCalled();
	});

	it('swaps a pick that became incompatible for a compatible tier when the rule changes', async () => {
		mockTiers([tier('open', 'public'), tier('members-only', 'members')]);
		const { onSelectionsChange } = renderSection('public', { 'evt-1': 'members-only' });

		await waitFor(() => expect(onSelectionsChange).toHaveBeenCalled());
		expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'open' });
	});

	it('shows the server message beside the control as an alert', async () => {
		mockTiers([tier('open', 'public')]);
		renderSection(
			'public',
			{ 'evt-1': 'open' },
			{
				error: "This tier's purchase rule is stricter than the pass's, so the pass cannot cover it."
			}
		);

		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent('stricter than the pass');
		expect(screen.getByTestId('pass-tier-mapping')).toHaveAttribute('aria-describedby', alert.id);
	});

	it('lets the checkbox re-include an excluded event with a compatible tier', async () => {
		mockTiers([tier('members-only', 'members'), tier('open', 'public')]);
		const { onSelectionsChange } = renderSection('public', { 'evt-1': null });

		const checkbox = await screen.findByRole('checkbox');
		await userEvent.click(checkbox);
		expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'open' });
	});

	it('members -> public -> members restores coverage of a members-only event', async () => {
		mockTiers([tier('members-only', 'members')]);
		const onSelectionsChange = vi.fn();
		let selections: Record<string, string | null | undefined> = { 'evt-1': 'members-only' };
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const view = render(QueryClientTestWrapper, {
			props: {
				client,
				component: PassTierMappingSection,
				componentProps: {
					events: [event],
					accessToken: 'tok',
					currency: 'EUR',
					passPurchasableBy: 'members',
					selections,
					onSelectionsChange
				}
			}
		});
		await screen.findByLabelText(/Tier for Week 1/);

		const props = (passPurchasableBy: string) => ({
			events: [event],
			accessToken: 'tok',
			currency: 'EUR',
			passPurchasableBy,
			selections,
			onSelectionsChange: (next: Record<string, string | null | undefined>) => {
				selections = next;
				onSelectionsChange(next);
			}
		});

		// members -> public: the only tier is now stricter than the pass.
		await view.rerender({ componentProps: props('public') });
		await waitFor(() => expect(onSelectionsChange).toHaveBeenCalled());
		// Dropped to "no choice" (undefined), NOT the explicit-exclusion null.
		expect(selections['evt-1']).toBeUndefined();
		expect(selections['evt-1']).not.toBeNull();

		// public -> members: the pick re-defaults.
		await view.rerender({ componentProps: props('members') });
		await waitFor(() => expect(selections['evt-1']).toBe('members-only'));
	});

	describe('non-open events (#1345)', () => {
		const events = [
			{ ...event, id: 'evt-open', name: 'Open week', status: 'open' },
			{ ...event, id: 'evt-draft', name: 'Draft week', status: 'draft' }
		] as EventInListSchema[];

		it('pre-selects open events only and keeps the others selectable by hand', async () => {
			mockTiers([tier('t', 'public')]);
			const { onSelectionsChange } = renderSection('public', {}, { events });

			await waitFor(() => expect(onSelectionsChange).toHaveBeenCalled());
			expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-open': 't' });

			const draft = screen.getByRole('checkbox', { name: /Draft week/ });
			expect(draft).toBeEnabled();
			await userEvent.click(draft);
			expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-draft': 't' });
		});

		it('drops an incompatible pick on a non-open event instead of re-defaulting it', async () => {
			mockTiers([tier('open', 'public'), tier('members-only', 'members')]);
			const { onSelectionsChange } = renderSection(
				'public',
				{ 'evt-open': 'members-only', 'evt-draft': 'members-only' },
				{ events }
			);

			await waitFor(() => expect(onSelectionsChange).toHaveBeenCalled());
			const next = onSelectionsChange.mock.lastCall?.[0];
			expect(next['evt-open']).toBe('open');
			expect(next['evt-draft']).toBeUndefined();
		});
	});
});

const FAILURES = [
	['no response', { data: undefined, error: {}, response: undefined }],
	['500', { data: undefined, error: { detail: 'boom' }, response: { ok: false, status: 500 } }],
	// In the browser a 401 says only that the page has no usable token yet.
	['401', { data: undefined, error: { detail: 'auth' }, response: { ok: false, status: 401 } }],
	['429', { data: undefined, error: { detail: 'slow' }, response: { ok: false, status: 429 } }]
] as const;

describe('PassTierMappingSection: failed tier load (#1592)', () => {
	beforeEach(() => vi.resetAllMocks());

	const events = [
		{ ...event, id: 'evt-1', name: 'Week 1' },
		{ ...event, id: 'evt-2', name: 'Week 2' }
	] as EventInListSchema[];

	const page = (results: TicketTierDetailSchema[], next: string | null = null) =>
		({ data: { results, next }, error: undefined }) as never;

	const failedText = () => m['seriesPassAdmin.tiersLoadFailed']();
	const retryButton = () => screen.getByRole('button', { name: m['seriesPass.retry']() });

	it.each(FAILURES)('%s: shows the error, and retry loads the tiers', async (_, failure) => {
		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue(failure as never);
		const onTiersLoaded = vi.fn();
		const { onSelectionsChange } = renderSection('public', {}, { onTiersLoaded });

		expect(await screen.findByRole('alert')).toHaveTextContent(failedText());
		expect(retryButton()).toHaveAttribute('type', 'button');
		expect(screen.queryByText(m['seriesPassAdmin.noEligibleTiers']())).toBeNull();
		expect(screen.queryByRole('checkbox')).toBeNull();
		expect(onSelectionsChange).not.toHaveBeenCalled();
		expect(onTiersLoaded).not.toHaveBeenCalled();
		expect(eventadminticketsListTicketTiers).toHaveBeenCalledTimes(1);

		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue(page([tier('open', 'public')]));
		await userEvent.click(retryButton());

		expect(await screen.findByRole('checkbox', { name: /Week 1/ })).toBeInTheDocument();
		expect(screen.queryByRole('alert')).toBeNull();
		expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'open' });
		expect(onTiersLoaded).toHaveBeenCalled();
		await waitFor(() => expect(document.activeElement?.tagName).toBe('LEGEND'));
	});

	it('fails the whole section when one event fails, then defaults all after retry', async () => {
		vi.mocked(eventadminticketsListTicketTiers).mockImplementation(
			(options) =>
				Promise.resolve(
					options.path.event_id === 'evt-1' ? page([tier('a', 'public')]) : FAILURES[1][1]
				) as never
		);
		const { onSelectionsChange } = renderSection('public', {}, { events });

		expect(await screen.findByRole('alert')).toHaveTextContent(failedText());
		expect(screen.queryByRole('checkbox')).toBeNull();
		expect(onSelectionsChange).not.toHaveBeenCalled();

		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue(page([tier('a', 'public')]));
		await userEvent.click(retryButton());

		await waitFor(() =>
			expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'a', 'evt-2': 'a' })
		);
	});

	// The permission is per event, so a retry can never heal this.
	it.each([403, 404])('a refusal (%i) of one event leaves the others usable', async (status) => {
		vi.mocked(eventadminticketsListTicketTiers).mockImplementation(
			(options) =>
				Promise.resolve(
					options.path.event_id === 'evt-1'
						? page([tier('a', 'public')])
						: { data: undefined, error: { detail: 'no' }, response: { ok: false, status } }
				) as never
		);
		const { onSelectionsChange } = renderSection('public', {}, { events });

		expect(await screen.findByText(m['seriesPassAdmin.tiersRefused']())).toBeInTheDocument();
		expect(screen.queryByRole('alert')).toBeNull();
		expect(screen.queryByText(m['seriesPassAdmin.noEligibleTiers']())).toBeNull();
		expect(screen.getByRole('checkbox', { name: /Week 1/ })).toBeEnabled();
		expect(screen.getByRole('checkbox', { name: /Week 2/ })).toBeDisabled();
		expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'a' });
	});

	it('offers a tier from the second page and stops at the last page', async () => {
		vi.mocked(eventadminticketsListTicketTiers).mockImplementation(
			(options) =>
				Promise.resolve(
					options.query?.page === 2
						? page([tier('second', 'public')])
						: page([tier('usd', 'public', { currency: 'USD' })], 'next-url')
				) as never
		);
		const { onSelectionsChange } = renderSection('public');

		await waitFor(() => expect(onSelectionsChange).toHaveBeenLastCalledWith({ 'evt-1': 'second' }));
		expect(eventadminticketsListTicketTiers).toHaveBeenCalledTimes(2);
		expect(
			vi.mocked(eventadminticketsListTicketTiers).mock.calls.map((call) => call[0].query)
		).toEqual([
			{ page: 1, page_size: 100 },
			{ page: 2, page_size: 100 }
		]);
	});

	it('stops at an empty page that still names a next page', async () => {
		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue(page([], 'next-url'));
		renderSection('public');

		expect(await screen.findByText(m['seriesPassAdmin.noEligibleTiers']())).toBeInTheDocument();
		expect(eventadminticketsListTicketTiers).toHaveBeenCalledOnce();
	});
});
