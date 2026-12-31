/**
 * The buyer's note and the guest's pronouns through the whole checkout: the
 * purchase flow, both controllers and the sheet. Only the API client is a mock.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import type { ComponentProps } from 'svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import CartCheckoutHarness from './CartCheckoutHarness.test.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';
import type { CheckboxSchema } from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';

const sdk = vi.hoisted(() => ({
	eventpublicticketsMultiTierCheckout: vi.fn(),
	eventpublicguestGuestMultiTierCheckout: vi.fn(),
	eventpublicticketsCheckoutSession: vi.fn(),
	eventpublicguestGuestCheckoutSession: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	...sdk
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast }));

const auth = $state({ isAuthenticated: false });
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get isAuthenticated() {
			return auth.isAuthenticated;
		},
		accessToken: null,
		user: null
	}
}));

const tier: TierSchemaWithId = {
	id: 'tier-1',
	event_id: 'event-1',
	name: 'Entry',
	price: '10.00',
	currency: 'EUR',
	total_available: null,
	seat_assignment_mode: 'none',
	payment_method: 'online'
};

type HarnessApi = Parameters<ComponentProps<typeof CartCheckoutHarness>['onReady']>[0];

interface Setup {
	isAuthenticated?: boolean;
	acceptsNotes?: boolean;
	eventBoxes?: CheckboxSchema[];
	requireTicketNames?: boolean;
	paymentMethod?: TierSchemaWithId['payment_method'];
}

function renderHarness({
	isAuthenticated = true,
	acceptsNotes = true,
	eventBoxes = [],
	requireTicketNames = false,
	paymentMethod = 'online'
}: Setup): HarnessApi {
	auth.isAuthenticated = isAuthenticated;
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
	});
	let api: HarnessApi | undefined;
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: CartCheckoutHarness,
			componentProps: {
				isAuthenticated,
				acceptsNotes,
				eventBoxes,
				requireTicketNames,
				tiers: [{ ...tier, payment_method: paymentMethod }],
				onReady: (ready: HarnessApi) => (api = ready)
			}
		}
	});
	if (!api) throw new Error('harness not ready');
	return api;
}

async function openSheet(setup: Setup = {}) {
	const api = renderHarness(setup);
	api.cart.setQuantity(api.tiers[0], 2);
	if (setup.isAuthenticated === false) api.flow.guestIdentity.email = 'guest@example.com';
	await api.flow.handleCartBuy();
	await screen.findByRole('dialog');
	return api;
}

const noteField = () => screen.getByRole('textbox', { name: m['rsvpNoteDialog.noteLabel']() });
const queryNoteField = () =>
	screen.queryByRole('textbox', { name: m['rsvpNoteDialog.noteLabel']() });
const payButton = () => screen.getByRole('button', { name: m['cartSheet.payNow']() });

beforeEach(() => {
	vi.clearAllMocks();
});
afterEach(cleanup);

describe.each([
	['account', true, sdk.eventpublicticketsMultiTierCheckout, sdk.eventpublicticketsCheckoutSession],
	[
		'guest',
		false,
		sdk.eventpublicguestGuestMultiTierCheckout,
		sdk.eventpublicguestGuestCheckoutSession
	]
] as const)('checkout with a note (%s)', (_who, isAuthenticated, checkout, session) => {
	const bodyOf = (call = 0) => checkout.mock.calls[call][0].body;

	it('shows the field with its limit and counter, and sends the note trimmed', async () => {
		const user = userEvent.setup();
		checkout.mockResolvedValue({ data: {} });
		await openSheet({ isAuthenticated });

		expect(noteField()).toHaveAttribute('id', 'cart-sheet-note');
		expect(noteField()).toHaveAttribute('maxlength', '200');
		await user.type(noteField(), '  no nuts  ');
		expect(noteField()).toHaveAccessibleDescription(
			m['rsvpNoteDialog.counter']({ count: 11, max: 200 })
		);
		await user.click(payButton());

		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));
		expect(bodyOf().note).toBe('no nuts');
	});

	it.each(['', '   '])('sends no key for the note %j', async (note) => {
		checkout.mockResolvedValue({ data: {} });
		const api = await openSheet({ isAuthenticated });
		api.cart.note = note;

		await api.flow.handleSheetConfirm({ discountCode: '', billingInfo: null });

		expect(bodyOf()).not.toHaveProperty('note');
		expect(bodyOf()).not.toHaveProperty('pronouns');
	});

	it('has no field and sends no note when the event does not accept notes', async () => {
		checkout.mockResolvedValue({ data: {} });
		const api = await openSheet({
			isAuthenticated,
			acceptsNotes: false,
			eventBoxes: [{ id: 'e1', text: 'Rule', required: false }]
		});
		api.cart.note = 'left over';

		expect(queryNoteField()).toBeNull();
		await api.flow.handleSheetConfirm({ discountCode: '', billingInfo: null });

		expect(bodyOf()).not.toHaveProperty('note');
	});

	it('keeps the note when the sheet closes and opens again', async () => {
		const user = userEvent.setup();
		const api = await openSheet({ isAuthenticated });
		await user.type(noteField(), 'no nuts');

		api.flow.showCheckoutSheet = false;
		await waitFor(() => expect(queryNoteField()).toBeNull());
		await api.flow.handleCartBuy();

		await waitFor(() => expect(noteField()).toHaveValue('no nuts'));
	});

	it('shows the refusal of the server and keeps the note, without a retry', async () => {
		const user = userEvent.setup();
		checkout.mockResolvedValue({
			error: { detail: 'Notes are off.' },
			response: { status: 400 }
		});
		await openSheet({ isAuthenticated });
		await user.type(noteField(), 'no nuts');

		await user.click(payButton());

		// The guest sheet has a second alert (the payment notice).
		const refusal = await screen.findByText('Notes are off.');
		expect(refusal.closest('[role="alert"]')).not.toBeNull();
		expect(noteField()).toHaveValue('no nuts');
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	async function failedPayment(eventBoxes: CheckboxSchema[] = []) {
		const user = userEvent.setup();
		checkout.mockResolvedValue({ data: { requires_payment: true, reservation_id: 'res-1' } });
		session.mockResolvedValue({ error: { detail: 'no' }, response: { status: 500 } });
		const api = await openSheet({ isAuthenticated, eventBoxes });
		if (!isAuthenticated) api.flow.guestIdentity.pronouns = 'elle';
		await user.type(noteField(), 'no nuts');
		if (eventBoxes.length > 0) {
			await user.click(screen.getByRole('checkbox', { name: 'Rule' }));
		}
		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(api.flow.isProcessing).toBe(false));
		return { user, api };
	}

	it('resumes the held reservation with the same note', async () => {
		const { user } = await failedPayment();

		await user.click(payButton());

		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('reserves again with another note', async () => {
		const { user } = await failedPayment();
		await user.type(noteField(), ' please');

		await user.click(payButton());

		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
		expect(bodyOf(1).note).toBe('no nuts please');
	});

	it('locks the sent boxes only while the note is the sent one', async () => {
		const { user, api } = await failedPayment([{ id: 'e1', text: 'Rule', required: true }]);
		const shownBox = () => screen.getByRole('checkbox', { name: 'Rule' });
		await waitFor(() => expect(shownBox()).toHaveAttribute('aria-disabled', 'true'));

		await user.type(noteField(), 'x');
		await waitFor(() => expect(shownBox()).not.toHaveAttribute('aria-disabled'));

		api.cart.note = 'no nuts';
		await waitFor(() => expect(shownBox()).toHaveAttribute('aria-disabled', 'true'));
	});

	it.runIf(!isAuthenticated)('reserves again with other pronouns', async () => {
		const { user, api } = await failedPayment();
		api.flow.guestIdentity.pronouns = 'il';

		await user.click(payButton());

		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
		expect(bodyOf(1).pronouns).toBe('il');
	});

	it.runIf(!isAuthenticated)('peeks at the resume with note and pronouns', async () => {
		const { api } = await failedPayment();
		const peek = () => api.flow.wouldResumeGuestCheckout({ discountCode: '', billingInfo: null });
		expect(peek()).toBe(true);

		api.cart.note = 'other';
		expect(peek()).toBe(false);
		api.cart.note = 'no nuts';
		api.flow.guestIdentity.pronouns = 'il';
		expect(peek()).toBe(false);
		api.flow.guestIdentity.pronouns = ' elle ';
		expect(peek()).toBe(true);
	});
});

describe('direct "Buy" of an account', () => {
	const checkout = sdk.eventpublicticketsMultiTierCheckout;

	it('opens the sheet when the event accepts notes', async () => {
		const api = renderHarness({});
		api.cart.setQuantity(api.tiers[0], 1);

		await api.flow.handleCartBuy();

		await screen.findByRole('dialog');
		expect(checkout).not.toHaveBeenCalled();
	});

	it('pays at once when the event does not accept notes', async () => {
		checkout.mockResolvedValue({ data: {} });
		const api = renderHarness({ acceptsNotes: false });
		api.cart.setQuantity(api.tiers[0], 1);
		api.cart.note = 'left over';

		await api.flow.handleCartBuy();

		expect(checkout).toHaveBeenCalledTimes(1);
		expect(checkout.mock.calls[0][0].body).not.toHaveProperty('note');
		expect(screen.queryByRole('dialog')).toBeNull();
	});
});

describe('the ticket of a guest with pronouns', () => {
	// The API saves the pronouns only on a ticket that has the guest's own name.
	it('has the name of the guest form, on one ticket, after a corrected name', async () => {
		const user = userEvent.setup();
		const checkout = sdk.eventpublicguestGuestMultiTierCheckout;
		checkout.mockResolvedValue({ data: {} });
		await openSheet({ isAuthenticated: false, requireTicketNames: true });

		await user.type(screen.getByLabelText(m['guest_attendance.first_name_label']()), 'Ada');
		const lastName = screen.getByLabelText(m['guest_attendance.last_name_label']());
		await user.type(lastName, 'Lovelace');
		await user.selectOptions(
			screen.getByRole('combobox', { name: m['guest_attendance.pronouns_label']() }),
			'they/them'
		);
		await user.type(
			screen.getByRole('textbox', { name: m['cartSheet.nameLabel']({ index: 2 }) }),
			'Charles Babbage'
		);
		await user.clear(lastName);
		await user.type(lastName, 'Byron');
		await user.click(payButton());

		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));
		const { body } = checkout.mock.calls[0][0];
		expect(body).toMatchObject({ first_name: 'Ada', last_name: 'Byron', pronouns: 'they/them' });
		expect(body.items[0].tickets).toEqual([
			{ guest_name: 'Ada Byron' },
			{ guest_name: 'Charles Babbage' }
		]);
	});
});

describe('sign-in in the page', () => {
	it('clears the note and the pronouns of the guest', async () => {
		const api = await openSheet({ isAuthenticated: false });
		api.cart.note = 'no nuts';
		api.flow.guestIdentity.pronouns = 'elle';

		auth.isAuthenticated = true;

		await waitFor(() => expect(api.cart.isEmpty).toBe(true));
		expect(api.cart.note).toBe('');
		expect(api.flow.guestIdentity.pronouns).toBe('');
	});
});

describe('a guest cart that waits for a click on the emailed link (#2118)', () => {
	it.each([
		['online', true, m['cartSheet.payNow']],
		['offline', false, m['cartSheet.reserve']]
	] as const)(
		'knows for an %s tier if the link leads to a payment',
		async (paymentMethod, paid, label) => {
			sdk.eventpublicguestGuestMultiTierCheckout.mockResolvedValue({
				data: { message: 'Check your email', tickets: [], requires_payment: false },
				response: { ok: true, status: 200 }
			});
			const user = userEvent.setup();
			const api = await openSheet({ isAuthenticated: false, paymentMethod });
			await user.click(screen.getByRole('button', { name: label() }));

			await waitFor(() => expect(api.flow.guestEmailConfirmation).not.toBeNull());
			expect(api.flow.guestEmailConfirmation).toMatchObject({ email: 'guest@example.com', paid });
			// The cart is empty by now, so the value was read before.
			expect(api.cart.isEmpty).toBe(true);
		}
	);

	it('knows it also when a sign-in empties the cart before the answer', async () => {
		let answer: (value: unknown) => void = () => undefined;
		const checkout = sdk.eventpublicguestGuestMultiTierCheckout;
		checkout.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		const api = await openSheet({ isAuthenticated: false });
		await userEvent.setup().click(payButton());
		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));

		auth.isAuthenticated = true;
		await waitFor(() => expect(api.cart.isEmpty).toBe(true));
		answer({
			data: { message: 'Check your email', tickets: [], requires_payment: false },
			response: { ok: true, status: 200 }
		});

		await waitFor(() => expect(api.flow.guestEmailConfirmation).not.toBeNull());
		expect(api.flow.guestEmailConfirmation?.paid).toBe(true);
	});
});
