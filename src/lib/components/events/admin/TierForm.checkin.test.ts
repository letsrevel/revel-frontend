import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import TierForm from './TierForm.svelte';
import type { TicketTierDetailSchema } from '$lib/api/generated/types.gen';
import { eventadminticketsUpdateTicketTier } from '$lib/api/generated/sdk.gen';
import type { TierCheckInEventContext } from './check-in-offset';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventadminticketsCreateTicketTier: vi.fn(),
	eventadminticketsUpdateTicketTier: vi.fn(),
	eventadminticketsDeleteTicketTier: vi.fn()
}));

type UpdateResult = Awaited<ReturnType<typeof eventadminticketsUpdateTicketTier>>;

const baseTier = {
	id: 'tier-1',
	event_id: 'evt-1',
	name: 'VIP',
	payment_method: 'free',
	price_type: 'fixed',
	price: '0',
	currency: 'EUR',
	seat_assignment_mode: 'none',
	visibility: 'public',
	purchasable_by: 'public'
} as TicketTierDetailSchema;

const eventContext: TierCheckInEventContext = {
	start: '2026-10-10T20:00',
	end: '2026-10-11T02:00',
	checkInStart: null,
	checkInEnd: null
};

function renderForm(
	tier: Partial<TicketTierDetailSchema> = {},
	onClose = vi.fn(),
	context: Partial<TierCheckInEventContext> = {}
) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
	});
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: TierForm,
			componentProps: {
				tier: { ...baseTier, ...tier },
				eventId: 'evt-1',
				organizationSlug: 'acme',
				organizationStripeConnected: false,
				eventContext: { ...eventContext, ...context },
				onClose
			}
		}
	});
	return client;
}

function sentBody() {
	const call = vi.mocked(eventadminticketsUpdateTicketTier).mock.calls.at(-1);
	return call?.[0].body;
}

describe('TierForm per-tier check-in window (#945)', () => {
	beforeEach(() => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockReset();
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue({
			data: baseTier,
			error: undefined,
			response: { ok: true, status: 200 } as Response
		} as unknown as UpdateResult);
	});

	it('explains the fallback and sends null offsets when left empty', async () => {
		const user = userEvent.setup();
		renderForm();

		expect(screen.getAllByText("Defaults to the event's check-in window")).toHaveLength(2);
		await user.click(screen.getByRole('button', { name: 'Save Changes' }));

		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		expect(sentBody()).toMatchObject({ check_in_opens_offset: null, check_in_closes_offset: null });
	});

	it('prefills from a stored Django-form offset and round-trips it verbatim', async () => {
		const user = userEvent.setup();
		renderForm({ check_in_opens_offset: '-P0DT01H00M00S' });

		expect(screen.getByLabelText('Check-in opens')).toHaveValue('2026-10-10T19:00');
		expect(screen.getByText('1 hour before event start')).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		expect(sentBody()).toMatchObject({
			check_in_opens_offset: '-P0DT01H00M00S',
			check_in_closes_offset: null
		});
	});

	it('seeds a reopen from the saved response and closes without waiting on the refetch', async () => {
		const user = userEvent.setup();
		const onClose = vi.fn();
		const listKey = ['event-admin', 'evt-1', 'ticket-tiers'];
		const saved = {
			...baseTier,
			check_in_opens_offset: '-P0DT01H00M00S'
		} as TicketTierDetailSchema;
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue({
			data: saved,
			error: undefined,
			response: { ok: true, status: 200 } as Response
		} as unknown as UpdateResult);
		const client = renderForm({}, onClose);
		// The list as TicketingStep caches it: the stale tier, no check-in window.
		client.setQueryData(listKey, { data: { results: [baseTier] } });
		// A refetch that never settles proves close does not wait on it.
		const observer = new QueryObserver(client, {
			queryKey: listKey,
			queryFn: () => new Promise<never>(() => undefined)
		});
		const unsubscribe = observer.subscribe(vi.fn());
		onTestFinished(unsubscribe);

		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

		const cached = client.getQueryData<{ data: { results: TicketTierDetailSchema[] } }>(listKey);
		const fromCache = cached?.data.results.find((t) => t.id === 'tier-1');
		expect(fromCache?.check_in_opens_offset).toBe('-P0DT01H00M00S');

		cleanup();
		renderForm(fromCache ?? {});
		expect(screen.getByLabelText('Check-in opens')).toHaveValue('2026-10-10T19:00');
	});

	it('converts a picked time into an offset from the event start', async () => {
		const user = userEvent.setup();
		renderForm();

		await fireEvent.input(screen.getByLabelText('Check-in closes'), {
			target: { value: '2026-10-11T10:30' }
		});
		expect(screen.getByText('14 hours 30 minutes after event start')).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		expect(sentBody()).toMatchObject({ check_in_closes_offset: 'PT14H30M' });
	});

	it('clears an offset back to the event window', async () => {
		const user = userEvent.setup();
		renderForm({ check_in_opens_offset: 'PT2H' });

		await user.click(screen.getByRole('button', { name: 'Clear check-in opening time' }));
		expect(screen.getByLabelText('Check-in opens')).toHaveValue('');
		// The clear button unmounts; focus must land on its input, not <body>.
		await waitFor(() => expect(screen.getByLabelText('Check-in opens')).toHaveFocus());

		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		expect(sentBody()).toMatchObject({ check_in_opens_offset: null });
	});

	it('warns when the resolved window would be empty', async () => {
		renderForm();

		// Opens after the inherited event end (02:00 next day).
		await fireEvent.input(screen.getByLabelText('Check-in opens'), {
			target: { value: '2026-10-11T03:00' }
		});
		const live = screen
			.getAllByRole('status')
			.find((el) => /close before it opens/.test(el.textContent ?? ''));
		expect(live).toBeDefined();
	});

	it('blocks saving an offset beyond 364 days', async () => {
		renderForm();

		await fireEvent.input(screen.getByLabelText('Check-in closes'), {
			target: { value: '2027-10-10T20:00' }
		});
		expect(screen.getByText('Must be within 364 days of the event start.')).toBeInTheDocument();
		expect(screen.getByLabelText('Check-in closes')).toHaveAttribute('aria-invalid', 'true');
		expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
	});

	/** Picks a closing time only, so the opening side is the event's. */
	async function emptyWindowAfterClosingAt(
		closes: string,
		context: Partial<TierCheckInEventContext>
	): Promise<boolean> {
		renderForm({}, vi.fn(), context);
		await fireEvent.input(screen.getByLabelText('Check-in closes'), {
			target: { value: closes }
		});
		return screen.queryByText(/close before it opens/) !== null;
	}

	// The event starts at 20:00.
	it.each([
		['between the lead time and the start', 120, '2026-10-10T19:00', false],
		['at the lead time', 120, '2026-10-10T18:00', true],
		['before the lead time', 120, '2026-10-10T17:00', true],
		['before the start with a lead of 0', 0, '2026-10-10T19:30', true],
		['after the start with a lead of 0', 0, '2026-10-10T20:30', false],
		['after the default hour when the lead is unknown', undefined, '2026-10-10T19:30', false],
		['at the default hour when the lead is unknown', undefined, '2026-10-10T19:00', true]
	])('checks a tier that closes %s', async (_, checkInLeadMinutes, closes, empty) => {
		expect(await emptyWindowAfterClosingAt(closes, { checkInLeadMinutes })).toBe(empty);
	});

	it('prefers the exact event opening over the lead time', async () => {
		const context = { checkInStart: '2026-10-10T17:00', checkInLeadMinutes: 60 };
		expect(await emptyWindowAfterClosingAt('2026-10-10T18:00', context)).toBe(false);
	});

	it('counts the lead as elapsed time across a clock change', async () => {
		const previousTz = process.env.TZ;
		process.env.TZ = 'Europe/Vienna';
		onTestFinished(() => {
			if (previousTz === undefined) delete process.env.TZ;
			else process.env.TZ = previousTz;
		});
		// Clocks jump 02:00 → 03:00: two elapsed hours before 04:00 is 01:00.
		const context = { start: '2026-03-29T04:00', end: '2026-03-29T08:00', checkInLeadMinutes: 120 };
		expect(await emptyWindowAfterClosingAt('2026-03-29T01:30', context)).toBe(false);
	});
});
