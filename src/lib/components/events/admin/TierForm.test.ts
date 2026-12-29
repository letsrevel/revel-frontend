import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import TierForm from './TierForm.svelte';
import type { TicketTierDetailSchema } from '$lib/api/generated/types.gen';
import {
	eventadminticketsCreateTicketTier,
	eventadminticketsUpdateTicketTier
} from '$lib/api/generated/sdk.gen';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventadminticketsCreateTicketTier: vi.fn(),
	eventadminticketsUpdateTicketTier: vi.fn(),
	eventadminticketsDeleteTicketTier: vi.fn()
}));

vi.mock('$lib/components/organization/stripe-connect', () => ({
	requestStripeOnboardingLink: vi.fn()
}));
import { requestStripeOnboardingLink } from '$lib/components/organization/stripe-connect';

type UpdateResult = Awaited<ReturnType<typeof eventadminticketsUpdateTicketTier>>;
type CreateResult = Awaited<ReturnType<typeof eventadminticketsCreateTicketTier>>;

// The generated client resolves (never rejects) with `error` set to the parsed
// response body on HTTP errors — mirror both shapes here.
function ok<T>(data: T) {
	return { data, error: undefined, response: { ok: true, status: 200 } as Response };
}

function apiError(body: unknown, status = 400) {
	return { data: undefined, error: body, response: { ok: false, status } as Response };
}

// Minimal paused ONLINE tier — the shape BE #945 guards: resuming it without
// Stripe Connect now answers 400 StripeNotConnectedError.
const pausedOnlineTier = {
	id: 'tier-1',
	event_id: 'evt-1',
	name: 'General Admission',
	payment_method: 'online',
	price_type: 'fixed',
	price: '25.00',
	currency: 'EUR',
	sales_paused: true,
	seat_assignment_mode: 'none',
	visibility: 'public',
	purchasable_by: 'public'
} as TicketTierDetailSchema;

function renderForm(
	tier: TicketTierDetailSchema | null = pausedOnlineTier,
	extraProps: Record<string, unknown> = {}
) {
	const onClose = vi.fn();
	// Mirrors the app QueryClient: a default mutations.onError (the global
	// "Action failed" toast in +layout.svelte) that skips errors marked
	// `silent: true`. TierForm renders its own inline panel, so its thrown
	// errors must carry that flag.
	const globalOnError = vi.fn();
	const client = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false, onError: globalOnError }
		}
	});
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: TierForm,
			componentProps: {
				tier,
				eventId: 'evt-1',
				organizationSlug: 'acme',
				organizationStripeConnected: true,
				onClose,
				...extraProps
			}
		}
	});
	return { onClose, globalOnError };
}

describe('TierForm API error surfacing', () => {
	beforeEach(() => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			apiError({ detail: 'You must connect to Stripe first.' }) as unknown as UpdateResult
		);
		vi.mocked(eventadminticketsCreateTicketTier).mockResolvedValue(
			apiError({ detail: 'You must connect to Stripe first.' }) as unknown as CreateResult
		);
	});

	it('keeps the dialog open and shows the backend detail when an update is rejected', async () => {
		const user = userEvent.setup();
		const { onClose } = renderForm();

		await user.click(screen.getByRole('button', { name: 'Save Changes' }));

		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		await waitFor(() =>
			expect(screen.getByText('You must connect to Stripe first.')).toBeInTheDocument()
		);
		expect(onClose).not.toHaveBeenCalled();
	});

	it('marks the thrown error silent so the global "Action failed" toast is suppressed', async () => {
		const user = userEvent.setup();
		const { globalOnError } = renderForm();

		await user.click(screen.getByRole('button', { name: 'Save Changes' }));

		await waitFor(() => expect(globalOnError).toHaveBeenCalled());
		// The inline panel is the only feedback: the global handler must see
		// `silent: true` (the RefundTicketDialog convention) and skip its toast.
		expect(globalOnError.mock.calls[0][0]).toMatchObject({ silent: true });
	});

	it('closes the dialog when the update succeeds', async () => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			ok(pausedOnlineTier) as unknown as UpdateResult
		);
		const user = userEvent.setup();
		const { onClose } = renderForm();

		await user.click(screen.getByRole('button', { name: 'Save Changes' }));

		await waitFor(() => expect(onClose).toHaveBeenCalled());
	});

	it('keeps the dialog open and shows the backend detail when a create is rejected', async () => {
		const user = userEvent.setup();
		const { onClose } = renderForm(null);

		// Fill the name via a direct input event: the dialog also mounts the
		// tiptap MarkdownEditor, which can steal focus mid-`user.type` and
		// swallow keystrokes (flaky in jsdom).
		const nameInput = screen.getByLabelText(/Tier Name/i);
		await fireEvent.input(nameInput, { target: { value: 'Early Bird' } });
		await waitFor(() => expect(nameInput).toHaveValue('Early Bird'));
		const createButton = screen.getByRole('button', { name: 'Create Tier' });
		// The submit button stays disabled until the name state flushes; clicking
		// a still-disabled button is a silent no-op, so wait for it.
		await waitFor(() => expect(createButton).toBeEnabled());
		await user.click(createButton);

		await waitFor(() => expect(eventadminticketsCreateTicketTier).toHaveBeenCalled());
		await waitFor(() =>
			expect(screen.getByText('You must connect to Stripe first.')).toBeInTheDocument()
		);
		expect(onClose).not.toHaveBeenCalled();
	});
});

// BE #1643 (#1602, rule D2): a FREE tier with price > 0 answers 400 `{errors:{price:[msg]}}`;
// the tier endpoints also answer 422 `{detail}` (billing info, country rules).
describe('TierForm — FREE tier price 400 and 422 reach the user (#1602)', () => {
	const freeMsg = 'A free tier cannot have a price.';
	beforeEach(() => vi.clearAllMocks());

	async function submitCreate(opts: { free?: boolean } = {}) {
		const user = userEvent.setup();
		const view = renderForm(null);
		const nameInput = screen.getByLabelText(/Tier Name/i);
		await fireEvent.input(nameInput, { target: { value: 'Early Bird' } });
		await waitFor(() => expect(nameInput).toHaveValue('Early Bird'));
		if (opts.free) {
			await user.selectOptions(screen.getByLabelText(/Payment Method/), 'free');
			await waitFor(() => expect(screen.getByLabelText(/Payment Method/)).toHaveValue('free'));
		}
		const createButton = screen.getByRole('button', { name: 'Create Tier' });
		await waitFor(() => expect(createButton).toBeEnabled());
		await user.click(createButton);
		return view;
	}

	it('update: shows the backend price message in the error panel, dialog stays open', async () => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			apiError({ errors: { price: [freeMsg] } }) as unknown as UpdateResult
		);
		const user = userEvent.setup();
		const { onClose } = renderForm({
			...pausedOnlineTier,
			payment_method: 'free',
			price: '5.00'
		} as TicketTierDetailSchema);
		expect(screen.getByLabelText(/Payment Method/)).toHaveValue('free');
		await user.click(screen.getByRole('button', { name: 'Save Changes' }));

		const panel = await screen.findByText(freeMsg);
		// A free tier always sends price 0; payment_method is omitted on update when it is
		// unchanged (omitUnchangedZeroRuleFields), so the price is the free-mode evidence.
		expect(vi.mocked(eventadminticketsUpdateTicketTier).mock.calls[0][0].body).toMatchObject({
			price: '0'
		});
		expect(screen.getAllByText(freeMsg)).toHaveLength(1);
		expect(panel.closest('[role="alert"]')).not.toBeNull();
		expect(onClose).not.toHaveBeenCalled();
	});

	it('create: shows the backend price message in the error panel', async () => {
		vi.mocked(eventadminticketsCreateTicketTier).mockResolvedValue(
			apiError({ errors: { price: [freeMsg] } }) as unknown as CreateResult
		);
		const { onClose } = await submitCreate({ free: true });

		const panel = await screen.findByText(freeMsg);
		expect(screen.getAllByText(freeMsg)).toHaveLength(1);
		expect(vi.mocked(eventadminticketsCreateTicketTier).mock.calls[0][0].body).toMatchObject({
			payment_method: 'free'
		});
		expect(panel.closest('[role="alert"]')).not.toBeNull();
		expect(onClose).not.toHaveBeenCalled();
	});

	it('create: a 422 detail reaches the user', async () => {
		vi.mocked(eventadminticketsCreateTicketTier).mockResolvedValue(
			apiError({ detail: 'Complete the billing information.' }, 422) as unknown as CreateResult
		);
		await submitCreate();
		expect(await screen.findByText('Complete the billing information.')).toBeInTheDocument();
	});

	it('update: a 422 detail reaches the user', async () => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			apiError({ detail: 'Online payments are blocked here.' }, 422) as unknown as UpdateResult
		);
		const user = userEvent.setup();
		renderForm();
		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		expect(await screen.findByText('Online payments are blocked here.')).toBeInTheDocument();
	});
});

// #1001: with the event's country rules still loading (or failed), a card tier
// can't be vouched for — its save waits; a known-blocked legacy card tier still
// saves (rename / pause are allowed, Journey 29.3).
describe('TierForm — country rules gate', () => {
	beforeEach(() => vi.clearAllMocks());

	it('holds the save of a card tier while the rules are loading', () => {
		renderForm(pausedOnlineTier, { rules: { compliance: null, status: 'loading' } });
		const save = screen.getByRole('button', { name: 'Save Changes' });
		expect(save).toBeDisabled();
		expect(save).toHaveAccessibleDescription(/Checking this event's country rules/);
	});

	it('lets a known-blocked legacy card tier save (rename / pause)', () => {
		renderForm(pausedOnlineTier, {
			rules: {
				compliance: {
					venue_country: 'IT',
					online_payment: 'blocked',
					offline_payment: 'allowed',
					attendee_invoicing: 'allowed',
					notices: []
				},
				status: 'ready'
			}
		});
		expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
	});
});

describe('TierForm event-capacity warning', () => {
	const tierOf40 = { ...pausedOnlineTier, total_quantity: 40 } as TicketTierDetailSchema;

	it('forwards eventCapacity to the availability section and warns when exceeded', () => {
		renderForm(tierOf40, { eventCapacity: 30 });

		expect(screen.getByTestId('tier-capacity-warning')).toBeInTheDocument();
	});

	it('does not warn without an event capacity', () => {
		renderForm(tierOf40);

		expect(screen.queryByTestId('tier-capacity-warning')).not.toBeInTheDocument();
	});
});

describe('TierForm cancellation defaults', () => {
	beforeEach(() => {
		vi.mocked(eventadminticketsCreateTicketTier).mockResolvedValue(
			ok(pausedOnlineTier) as unknown as CreateResult
		);
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			ok(pausedOnlineTier) as unknown as UpdateResult
		);
	});

	const TOGGLE = /Allow attendees to cancel their tickets/;

	it('defaults the toggle ON for a new free tier', () => {
		renderForm(null);
		expect(screen.getByLabelText(TOGGLE)).toBeChecked();
	});

	it('flips an untouched default OFF when a new tier becomes paid', async () => {
		const user = userEvent.setup();
		renderForm(null);
		await user.selectOptions(screen.getByLabelText(/Payment Method/), 'offline');
		await waitFor(() => expect(screen.getByLabelText(TOGGLE)).not.toBeChecked());
	});

	it('keeps the organizer choice once the toggle was touched', async () => {
		const user = userEvent.setup();
		renderForm(null);
		await user.click(screen.getByLabelText(TOGGLE)); // off
		await user.selectOptions(screen.getByLabelText(/Payment Method/), 'offline');
		await user.selectOptions(screen.getByLabelText(/Payment Method/), 'free');
		expect(screen.getByLabelText(TOGGLE)).not.toBeChecked();
	});

	it('submits cancellation fields for an existing free tier, without a refund policy', async () => {
		const user = userEvent.setup();
		renderForm({
			...pausedOnlineTier,
			payment_method: 'free',
			allow_user_cancellation: true,
			cancellation_deadline_minutes: 90,
			refund_policy: null
		} as TicketTierDetailSchema);
		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		const body = vi.mocked(eventadminticketsUpdateTicketTier).mock.calls[0][0].body;
		expect(body).toMatchObject({
			allow_user_cancellation: true,
			cancellation_deadline_minutes: 90,
			refund_policy: null
		});
		expect(body).not.toHaveProperty('cancellation_deadline_hours');
	});

	it('falls back to hours * 60 when the tier has no deadline in minutes', async () => {
		const user = userEvent.setup();
		vi.mocked(eventadminticketsUpdateTicketTier).mockClear();
		renderForm({
			...pausedOnlineTier,
			payment_method: 'free',
			allow_user_cancellation: true,
			cancellation_deadline_hours: 24,
			refund_policy: null
		} as TicketTierDetailSchema);
		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		const body = vi.mocked(eventadminticketsUpdateTicketTier).mock.calls[0][0].body;
		expect(body).toMatchObject({ cancellation_deadline_minutes: 1440 });
		expect(body).not.toHaveProperty('cancellation_deadline_hours');
	});

	it('disables Save when the deadline is over the 10 year maximum', async () => {
		const user = userEvent.setup();
		vi.mocked(eventadminticketsUpdateTicketTier).mockClear();
		renderForm({
			...pausedOnlineTier,
			payment_method: 'free',
			allow_user_cancellation: true,
			cancellation_deadline_minutes: 5_270_401,
			refund_policy: null
		} as TicketTierDetailSchema);
		expect(screen.getByText(/at most 10 years/)).toBeInTheDocument();
		const save = screen.getByRole('button', { name: 'Save Changes' });
		expect(save).toBeDisabled();
		await user.click(save);
		expect(eventadminticketsUpdateTicketTier).not.toHaveBeenCalled();
	});
});

describe('TierForm Stripe gate', () => {
	const gated = {
		organizationStripeConnected: false,
		stripeEmail: 'o@acme.test',
		isOwner: true,
		rules: { compliance: null, status: 'ready' }
	};
	const draft = {
		tierId: null,
		name: 'Early Bird',
		description: '',
		paymentMethod: 'online',
		priceType: 'fixed',
		price: '12.50',
		pwycMin: '1',
		pwycMax: '',
		currency: 'EUR',
		vatRateOverride: '',
		manualPaymentInstructions: '',
		totalQuantity: '40',
		salesStartAt: '',
		salesEndAt: '',
		maxTicketsPerUser: '',
		visibility: 'public',
		purchasableBy: 'public'
	};

	beforeEach(() => sessionStorage.clear());

	it('prefills from a restored draft', () => {
		renderForm(null, { ...gated, draft });
		expect(screen.getByLabelText(/Tier Name/i)).toHaveValue('Early Bird');
		expect(screen.getByLabelText(/Payment Method/)).toHaveValue('online');
	});

	it('holds the save while the Stripe gate shows, pointing the button at it', () => {
		renderForm(null, { ...gated, draft });
		const save = screen.getByRole('button', { name: 'Create Tier' });
		expect(save).toBeDisabled();
		expect(save).toHaveAttribute('aria-describedby', 'tier-stripe-gate');
		expect(eventadminticketsCreateTicketTier).not.toHaveBeenCalled();
	});

	it('releases the save once the org is connected and billing is fine', () => {
		renderForm(null, { ...gated, organizationStripeConnected: true, draft });
		expect(screen.getByRole('button', { name: 'Create Tier' })).not.toBeDisabled();
	});

	it('stashes the tier being built before heading to Stripe', async () => {
		const user = userEvent.setup();
		vi.mocked(requestStripeOnboardingLink).mockResolvedValue(window.location.href);
		renderForm(null, { ...gated, draft });
		await user.click(screen.getByRole('button', { name: 'Connect Stripe' }));
		await user.click(await screen.findByRole('button', { name: 'Connect to Stripe' }));
		await waitFor(() => expect(sessionStorage.getItem('revel:tier-draft:evt-1')).not.toBeNull());
		const stashed = JSON.parse(sessionStorage.getItem('revel:tier-draft:evt-1') ?? '{}');
		expect(stashed).toMatchObject({ name: 'Early Bird', paymentMethod: 'online', price: '12.50' });
		expect(requestStripeOnboardingLink).toHaveBeenCalledWith(
			'acme',
			'o@acme.test',
			expect.any(String),
			'event',
			'evt-1'
		);
	});
});

describe('TierForm legacy 0% tier carve-out (BE enforces the zero-rate rule on key presence)', () => {
	const legacy = {
		...pausedOnlineTier,
		sales_paused: false,
		vat_rate: '0.00',
		vat_exemption_reason: ''
	} as TicketTierDetailSchema;
	const orgVat = { vatRate: null, invoicingMode: 'auto', exemptionReason: '' };

	beforeEach(() => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockReset();
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			ok({ id: 'tier-1' }) as unknown as UpdateResult
		);
	});

	it('lets a plain rename through and omits the unchanged rule fields', async () => {
		const user = userEvent.setup();
		renderForm(legacy, { orgVat });
		const name = screen.getByLabelText(/Tier Name/i);
		await user.clear(name);
		await user.type(name, 'Renamed');
		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		const body = vi.mocked(eventadminticketsUpdateTicketTier).mock.calls[0][0].body as Record<
			string,
			unknown
		>;
		expect(body.name).toBe('Renamed');
		for (const k of [
			'payment_method',
			'price_type',
			'price',
			'pwyc_min',
			'pwyc_max',
			'vat_rate',
			'vat_exemption_reason'
		]) {
			expect(body).not.toHaveProperty(k);
		}
	});

	it('enforces the reason once a rule field (price) is touched', async () => {
		const user = userEvent.setup();
		renderForm(legacy, { orgVat });
		// A plain rename leaves the reason optional (see the test above)...
		expect(document.getElementById('vat-exemption-reason')).not.toBeRequired();
		// ...but touching the price brings the zero-rate rule back.
		const price = document.getElementById('price') as HTMLInputElement;
		await user.clear(price);
		await user.type(price, '30');
		await user.click(screen.getByRole('button', { name: 'Save Changes' }));
		expect(eventadminticketsUpdateTicketTier).not.toHaveBeenCalled();
		expect(document.getElementById('vat-exemption-reason')).toBeRequired();
	});
});

describe('TierForm checkboxes (#1610)', () => {
	const tier = {
		...pausedOnlineTier,
		payment_method: 'free',
		checkboxes: [{ id: 'a', text: 'House rules', required: true }]
	} as TicketTierDetailSchema;

	beforeEach(() => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockReset();
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			ok(tier) as unknown as UpdateResult
		);
	});

	const body = () => vi.mocked(eventadminticketsUpdateTicketTier).mock.calls[0][0].body;
	const save = () => screen.getByRole('button', { name: 'Save Changes' });

	it('leaves the list out when it did not change', async () => {
		renderForm(tier);
		await userEvent.click(save());
		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		expect(body()).not.toHaveProperty('checkboxes');
	});

	it('sends [] after the last box was removed', async () => {
		renderForm(tier);
		await userEvent.click(screen.getByRole('button', { name: 'Remove checkbox 1' }));
		await userEvent.click(save());
		await waitFor(() => expect(eventadminticketsUpdateTicketTier).toHaveBeenCalled());
		expect(body()?.checkboxes).toEqual([]);
	});

	it('holds the save while a row is blank', async () => {
		renderForm(tier);
		await userEvent.click(screen.getByRole('button', { name: 'Add checkbox' }));
		expect(save()).toBeDisabled();
		await userEvent.click(screen.getByRole('button', { name: 'Remove checkbox 2' }));
		expect(save()).toBeEnabled();
	});
});
