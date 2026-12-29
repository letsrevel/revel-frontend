/**
 * The buyer's checkboxes through the whole checkout (#1610): the purchase flow,
 * both controllers and the sheet. Only the API client is a mock.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import { tick, type ComponentProps } from 'svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import CartCheckoutHarness from './CartCheckoutHarness.test.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';
import type { CheckboxSchema } from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';

const sdk = vi.hoisted(() => ({
	eventpublicticketsMultiTierCheckout: vi.fn(),
	eventpublicguestGuestMultiTierCheckout: vi.fn(),
	eventpublicticketsCheckoutSession: vi.fn(),
	eventpublicguestGuestCheckoutSession: vi.fn(),
	seriespassSeriesPassCheckoutSession: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn(),
	eventpublicticketsListTiers: vi.fn(),
	eventpublicdiscoveryCancelCheckout: vi.fn(),
	eventpublicdiscoveryResumeCheckout: vi.fn(),
	eventpublicattendanceGetMyEventStatus: vi.fn(),
	eventpublicticketsValidateDiscount: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	...sdk
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast }));
const invalidateAll = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', async (importOriginal) => ({
	...(await importOriginal<typeof import('$app/navigation')>()),
	invalidateAll
}));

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

const box = (id: string, required = true): CheckboxSchema => ({ id, text: `Rule ${id}`, required });

const tier = (checkboxes: CheckboxSchema[] = [box('t1')]): TierSchemaWithId => ({
	id: 'tier-1',
	event_id: 'event-1',
	name: 'Entry',
	price: '10.00',
	currency: 'EUR',
	total_available: null,
	seat_assignment_mode: 'none',
	payment_method: 'online',
	checkboxes
});

type HarnessApi = Parameters<ComponentProps<typeof CartCheckoutHarness>['onReady']>[0];

interface Setup {
	isAuthenticated?: boolean;
	eventBoxes?: CheckboxSchema[];
	tierBoxes?: CheckboxSchema[];
	/** The tier offers invoices: the sheet shows the billing section. */
	invoicing?: boolean;
}

function renderHarness({
	isAuthenticated = true,
	eventBoxes = [box('e1')],
	tierBoxes = [box('t1')],
	invoicing = false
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
				eventBoxes,
				tiers: [{ ...tier(tierBoxes), invoicing_available: invoicing }],
				onReady: (ready: HarnessApi) => (api = ready)
			}
		}
	});
	if (!api) throw new Error('harness not ready');
	return api;
}

/** Two tickets in the cart, the sheet open, the guest's identity filled. */
async function openSheet(setup: Setup = {}) {
	const api = renderHarness(setup);
	api.cart.setQuantity(api.tiers[0], 2);
	if (setup.isAuthenticated === false) {
		api.flow.guestIdentity.email = 'guest@example.com';
		api.flow.guestIdentity.firstName = 'Ada';
		api.flow.guestIdentity.lastName = 'Lovelace';
	}
	await api.flow.handleCartBuy();
	await screen.findByRole('dialog');
	return api;
}

const eventBox = () => screen.getByRole('checkbox', { name: 'Rule e1' });
const tierBox = () => screen.getByRole('checkbox', { name: 'Rule t1' });
const payButton = () => screen.getByRole('button', { name: m['cartSheet.payNow']() });

async function tickAllAndPay(user: ReturnType<typeof userEvent.setup>) {
	await user.click(tierBox());
	await user.click(eventBox());
	await user.click(payButton());
}

const refusal = (code: string, ids: string[] = [], status = 400) => ({
	error: { detail: 'Server says no.', code, checkbox_ids: ids },
	response: { status }
});

function reloadReturns(eventBoxes: CheckboxSchema[], tierBoxes: CheckboxSchema[]) {
	sdk.eventpublicdetailsGetEvent.mockResolvedValue({ data: { checkboxes: eventBoxes } });
	sdk.eventpublicticketsListTiers.mockResolvedValue({
		data: [{ id: 'tier-1', price: '99.00', checkboxes: tierBoxes }]
	});
}

const reserved = { data: { requires_payment: true, reservation_id: 'res-1' } };
const sessionFails = (status: number) => ({ error: { detail: 'no' }, response: { status } });

beforeEach(() => {
	vi.clearAllMocks();
});
afterEach(cleanup);

describe.each([
	['account', true, sdk.eventpublicticketsMultiTierCheckout],
	['guest', false, sdk.eventpublicguestGuestMultiTierCheckout]
] as const)('checkout with checkboxes (%s)', (_who, isAuthenticated, checkout) => {
	const bodyOf = (call = 0) => checkout.mock.calls[call][0].body;

	it.each([
		['event boxes only', [box('e1')], []],
		['tier boxes only', [], [box('t1')]]
	])('direct "Buy" opens the sheet with %s', async (_name, eventBoxes, tierBoxes) => {
		const api = renderHarness({ isAuthenticated, eventBoxes, tierBoxes });
		api.cart.setQuantity(api.tiers[0], 1);
		await api.flow.handleCartBuy();
		await screen.findByRole('dialog');
		expect(screen.getByRole('checkbox', { name: /^Rule/ })).not.toBeChecked();
		expect(checkout).not.toHaveBeenCalled();
	});

	it('marks a missing tick, moves the focus to the first and sends nothing', async () => {
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });

		expect(payButton()).toBeEnabled();
		await user.click(payButton());

		expect(tierBox()).toHaveAttribute('aria-invalid', 'true');
		expect(eventBox()).toHaveAttribute('aria-invalid', 'true');
		await waitFor(() => expect(tierBox()).toHaveFocus());
		expect(checkout).not.toHaveBeenCalled();

		await user.click(tierBox());
		expect(tierBox()).not.toHaveAttribute('aria-invalid');
		await user.click(payButton());
		await waitFor(() => expect(eventBox()).toHaveFocus());
		expect(checkout).not.toHaveBeenCalled();
	});

	it('Enter in a PWYC field marks the missing tick and sends nothing', async () => {
		const user = userEvent.setup();
		const api = renderHarness({ isAuthenticated });
		api.tiers[0].price_type = 'pwyc';
		api.cart.setQuantity(api.tiers[0], 1);
		api.cart.setPwycAmount('tier-1', '10');
		if (!isAuthenticated) {
			Object.assign(api.flow.guestIdentity, { email: 'g@example.com', firstName: 'Ada' });
			api.flow.guestIdentity.lastName = 'Lovelace';
		}
		await api.flow.handleCartBuy();
		await screen.findByRole('dialog');

		await user.type(screen.getByRole('textbox', { name: /amount/i }), '{Enter}');

		await waitFor(() => expect(tierBox()).toHaveFocus());
		expect(tierBox()).toHaveAttribute('aria-invalid', 'true');
		expect(checkout).not.toHaveBeenCalled();
	});

	it('sends the ticks of the event and of the tier', async () => {
		const user = userEvent.setup();
		checkout.mockResolvedValue({ data: {} });
		await openSheet({ isAuthenticated, tierBoxes: [box('t1'), box('t2', false)] });

		await tickAllAndPay(user);

		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));
		expect(bodyOf().checkboxes).toEqual([{ id: 'e1', accepted: true }]);
		expect(bodyOf().items[0].checkboxes).toEqual([
			{ id: 't1', accepted: true },
			{ id: 't2', accepted: false }
		]);
	});

	it('sends no key at all without checkboxes', async () => {
		checkout.mockResolvedValue({ data: {} });
		const api = renderHarness({ isAuthenticated, eventBoxes: [], tierBoxes: [] });
		api.cart.setQuantity(api.tiers[0], 1);
		if (!isAuthenticated) api.flow.guestIdentity.email = 'guest@example.com';
		await api.flow.handleSheetConfirm({ discountCode: '', billingInfo: null });
		expect(Object.keys(bodyOf())).not.toContain('checkboxes');
		expect(Object.keys(bodyOf().items[0])).toEqual(['tier_id', 'tickets']);
	});

	// 403, 404 and 422 have their own meaning: the code must win over each.
	it.each([400, 409, 403, 404, 422])(
		'"checkbox_required" (status %i) with nothing left to mark: the server text, no toast',
		async (status) => {
			const user = userEvent.setup();
			checkout.mockResolvedValue(refusal('checkbox_required', ['t1'], status));
			await openSheet({ isAuthenticated });

			await tickAllAndPay(user);
			await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));

			// The server wants a tick that this page has: nothing to mark, so say why.
			expect(await screen.findByText('Server says no.')).toBeInTheDocument();
			expect(sdk.eventpublicdetailsGetEvent).not.toHaveBeenCalled();
			expect(toast.error).not.toHaveBeenCalled();
			expect(invalidateAll).not.toHaveBeenCalled();
		}
	);

	it('marks the named box that has no tick', async () => {
		checkout.mockResolvedValue(refusal('checkbox_required', ['e1']));
		const api = await openSheet({ isAuthenticated });
		api.cart.toggleTierCheckbox('tier-1', 't1', true);
		// Past the sheet's own gate, as a client with a wrong state would be.
		await api.flow.handleSheetConfirm({ discountCode: '', billingInfo: null });

		await waitFor(() => expect(eventBox()).toHaveFocus());
		expect(eventBox()).toHaveAttribute('aria-invalid', 'true');
		expect(tierBox()).not.toHaveAttribute('aria-invalid');
		expect(screen.queryByText('Server says no.')).not.toBeInTheDocument();
	});

	it.each([400, 409])(
		'"checkbox_changed" (status %i): loads again, unticks all, keeps the cart',
		async (status) => {
			const user = userEvent.setup();
			checkout.mockResolvedValue(refusal('checkbox_changed', ['t1'], status));
			reloadReturns([box('e1')], [box('t1')]);
			const api = await openSheet({ isAuthenticated });
			api.cart.setGuestName('tier-1', 0, 'Grace');

			await tickAllAndPay(user);

			expect(await screen.findByText(m['checkboxes.changed']())).toHaveAttribute('role', 'alert');
			expect(tierBox()).not.toBeChecked();
			expect(eventBox()).not.toBeChecked();
			expect(api.cart.quantityFor('tier-1')).toBe(2);
			expect(api.cart.groups[0].guestNames[0]).toBe('Grace');
			expect(api.cart.groups[0].tier.price).toBe('10.00');
			expect(sdk.eventpublicdetailsGetEvent).toHaveBeenCalledWith(
				expect.objectContaining({ headers: { 'X-Event-Token': 'invite-token' } })
			);
			expect(toast.error).not.toHaveBeenCalled();
			expect(invalidateAll).not.toHaveBeenCalled();
		}
	);

	it('an unknown id: loads again, keeps the ticks, adds none and marks the new box', async () => {
		const user = userEvent.setup();
		checkout.mockResolvedValue(refusal('checkbox_required', ['new']));
		reloadReturns([box('e1'), box('new')], [box('t1'), box('t9', false)]);
		const api = await openSheet({ isAuthenticated });

		await tickAllAndPay(user);

		expect(await screen.findByText(m['checkboxes.updated']())).toBeInTheDocument();
		expect(tierBox()).toBeChecked();
		expect(eventBox()).toBeChecked();
		const added = screen.getByRole('checkbox', { name: 'Rule new' });
		expect(added).not.toBeChecked();
		expect(added).toHaveAttribute('aria-invalid', 'true');
		await waitFor(() => expect(added).toHaveFocus());
		// The page's copies have the new boxes: a tier added later gets them.
		expect(api.event.checkboxes?.map((b) => b.id)).toEqual(['e1', 'new']);
		expect(api.tiers[0].checkboxes?.map((b) => b.id)).toEqual(['t1', 't9']);
	});

	it('shows the server text for "checkbox_duplicate"', async () => {
		const user = userEvent.setup();
		checkout.mockResolvedValue(refusal('checkbox_duplicate', ['t1']));
		await openSheet({ isAuthenticated });

		await tickAllAndPay(user);

		expect(await screen.findByText('Server says no.')).toBeInTheDocument();
		expect(sdk.eventpublicdetailsGetEvent).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('a failed reload changes nothing, and the next try loads again', async () => {
		const user = userEvent.setup();
		checkout.mockResolvedValue(refusal('checkbox_changed'));
		sdk.eventpublicdetailsGetEvent.mockResolvedValue({ error: { detail: 'down' } });
		sdk.eventpublicticketsListTiers.mockResolvedValue({ data: [] });
		const api = await openSheet({ isAuthenticated });

		await tickAllAndPay(user);

		expect(await screen.findByText(m['checkboxes.reloadFailed']())).toBeInTheDocument();
		expect(tierBox()).toBeChecked();
		expect(eventBox()).toBeChecked();

		reloadReturns([box('e1')], [box('t1')]);
		await waitFor(() => expect(api.flow.isProcessing).toBe(false));
		await user.click(await screen.findByRole('button', { name: m['cartSheet.payNow']() }));
		expect(await screen.findByText(m['checkboxes.changed']())).toBeInTheDocument();
	});

	it('a late reload writes nothing into a cart that was emptied', async () => {
		const user = userEvent.setup();
		checkout.mockResolvedValue(refusal('checkbox_changed'));
		let answer: (value: unknown) => void = () => undefined;
		sdk.eventpublicdetailsGetEvent.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		sdk.eventpublicticketsListTiers.mockResolvedValue({ data: [] });
		const api = await openSheet({ isAuthenticated });
		await tickAllAndPay(user);
		await waitFor(() => expect(sdk.eventpublicdetailsGetEvent).toHaveBeenCalled());
		expect(api.flow.isProcessing).toBe(true);

		api.cart.clear();
		api.cart.setQuantity(api.tiers[0], 1);
		api.cart.toggleTierCheckbox('tier-1', 't1', true);
		answer({ data: { checkboxes: [box('late')] } });

		await waitFor(() => expect(api.flow.isProcessing).toBe(false));
		expect(api.cart.groups[0].checkboxTicks).toEqual({ t1: true });
		expect(api.event.checkboxes?.map((b) => b.id)).toEqual(['e1']);
		expect(api.flow.checkboxes.notice).toBeNull();
	});
});

describe.each([
	['account', true, sdk.eventpublicticketsMultiTierCheckout, sdk.eventpublicticketsCheckoutSession],
	[
		'guest',
		false,
		sdk.eventpublicguestGuestMultiTierCheckout,
		sdk.eventpublicguestGuestCheckoutSession
	]
] as const)('a held payment (%s)', (_who, isAuthenticated, checkout, session) => {
	const bodyOf = (call: number) => checkout.mock.calls[call][0].body;
	const reason = () =>
		isAuthenticated ? m['checkboxes.lockedUser']() : m['checkboxes.lockedGuest']();

	async function failedPayment(sessionResult: unknown = sessionFails(500), invoicing = false) {
		const user = userEvent.setup();
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValue(sessionResult);
		const api = await openSheet({
			isAuthenticated,
			tierBoxes: [box('t1'), box('t2', false)],
			invoicing
		});
		await tickAllAndPay(user);
		await waitFor(() => expect(session).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(api.flow.isProcessing).toBe(false));
		return { user, api };
	}

	const optionalBox = () => screen.getByRole('checkbox', { name: 'Rule t2' });
	const expectFree = () => {
		for (const shown of [tierBox(), eventBox(), optionalBox()]) {
			expect(shown).not.toHaveAttribute('aria-disabled');
		}
	};
	const expectLocked = () => {
		for (const shown of [tierBox(), eventBox()]) {
			expect(shown).toBeChecked();
			expect(shown).toHaveAttribute('aria-disabled', 'true');
		}
		expect(optionalBox()).not.toBeChecked();
		expect(optionalBox()).toHaveAttribute('aria-disabled', 'true');
	};

	/** What makes the cart another purchase, and how to go back. */
	async function changePurchase(api: HarnessApi) {
		if (isAuthenticated) api.cart.setQuantity(api.tiers[0], 3);
		else api.flow.guestIdentity.email = 'other@example.com';
		await waitFor(expectFree);
	}
	async function restorePurchase(api: HarnessApi) {
		if (isAuthenticated) api.cart.setQuantity(api.tiers[0], 2);
		else api.flow.guestIdentity.email = 'guest@example.com';
		await waitFor(expectLocked);
	}

	it('frees the boxes for another purchase and sends the ticks on the screen', async () => {
		const { user, api } = await failedPayment();
		await changePurchase(api);
		await user.click(optionalBox());

		await user.click(payButton());

		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
		expect(bodyOf(1).items[0].checkboxes).toEqual([
			{ id: 't1', accepted: true },
			{ id: 't2', accepted: true }
		]);
	});

	it('locks the sent answers again for the held purchase, and "Pay" resumes it', async () => {
		const { user, api } = await failedPayment();
		await changePurchase(api);
		await user.click(optionalBox());

		await restorePurchase(api);

		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('shows another cart unticked and free after the way back from Stripe', async () => {
		const { api } = await failedPayment({ data: { checkout_url: '#stripe' } });
		await waitFor(() => expect(api.cart.isEmpty).toBe(true));

		api.cart.setQuantity(api.tiers[0], 1);
		await api.flow.handleCartBuy();
		await screen.findByRole('dialog');

		expectFree();
		expect(tierBox()).not.toBeChecked();
		expect(eventBox()).not.toBeChecked();
	});

	it('keeps the first reservation when the server refuses its replacement', async () => {
		const { user, api } = await failedPayment();
		await changePurchase(api);
		checkout.mockResolvedValue({ error: { detail: 'Too many.' }, response: { status: 400 } });
		await user.click(payButton());
		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
		await waitFor(() => expect(api.flow.isProcessing).toBe(false));

		await restorePurchase(api);

		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		expect(session.mock.calls[1][0]).toEqual({ path: { reservation_id: 'res-1' } });
		expect(checkout).toHaveBeenCalledTimes(2);
	});

	it('frees the boxes when the organizer changed one of them in the meantime', async () => {
		const { user, api } = await failedPayment();
		await changePurchase(api);
		checkout.mockResolvedValue(refusal('checkbox_changed', ['e1']));
		reloadReturns([box('e2')], [box('t1'), box('t2', false)]);
		await user.click(payButton());
		await screen.findByRole('checkbox', { name: 'Rule e2' });

		if (isAuthenticated) api.cart.setQuantity(api.tiers[0], 2);
		else api.flow.guestIdentity.email = 'guest@example.com';
		await tick();

		// "Pay" cannot resume with the new box, so nothing is locked.
		for (const id of ['e2', 't1', 't2']) {
			const shown = screen.getByRole('checkbox', { name: `Rule ${id}` });
			expect(shown).not.toHaveAttribute('aria-disabled');
			expect(shown).not.toBeChecked();
		}
	});

	it('frees the boxes when a discount code is applied, and locks them without it', async () => {
		const { user, api } = await failedPayment();
		sdk.eventpublicticketsValidateDiscount.mockResolvedValue({ data: { valid: true } });
		await user.click(screen.getByRole('button', { name: m['cartSheet.discountSection']() }));
		const code = screen.getByRole('textbox', { name: m['cartSheet.discountSection']() });
		await user.type(code, 'SAVE{Enter}');
		await waitFor(expectFree);

		await user.click(payButton());
		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
		expect(bodyOf(1).discount_code).toBe('SAVE');
		expect(api.flow.checkboxes.inputs.discountCode).toBe('SAVE');
	});

	async function requestInvoice(user: ReturnType<typeof userEvent.setup>, name: string) {
		await user.click(
			screen.getByRole('checkbox', { name: m['checkout.billing.requestInvoice']() })
		);
		await user.type(
			screen.getByRole('textbox', { name: new RegExp(m['checkout.billing.billingName']()) }),
			name
		);
	}

	it('frees the boxes when the billing info changes, and sends the screen ticks', async () => {
		const { user } = await failedPayment(sessionFails(500), true);
		await requestInvoice(user, 'ACME');
		await waitFor(expectFree);
		await user.click(optionalBox());

		await user.click(payButton());

		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
		expect(bodyOf(1).billing_info).toMatchObject({ billing_name: 'ACME' });
		expect(bodyOf(1).items[0].checkboxes).toContainEqual({ id: 't2', accepted: true });
	});

	it('locks again after the way back from Stripe only with the same billing info', async () => {
		const user = userEvent.setup();
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValue({ data: { checkout_url: '#stripe' } });
		const api = await openSheet({
			isAuthenticated,
			tierBoxes: [box('t1'), box('t2', false)],
			invoicing: true
		});
		await requestInvoice(user, 'ACME');
		await tickAllAndPay(user);
		await waitFor(() => expect(api.cart.isEmpty).toBe(true));

		api.cart.setQuantity(api.tiers[0], 2);
		await api.flow.handleCartBuy();
		await screen.findByRole('dialog');
		// The invoice section starts closed: "Pay" would not resume.
		expectFree();
		await requestInvoice(user, 'ACME');

		await waitFor(expectLocked);
		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('locks the sent answers and keeps the same reservation', async () => {
		const { user } = await failedPayment();

		const locked = tierBox();
		expect(locked).toHaveAttribute('aria-disabled', 'true');
		expect(locked).toHaveAccessibleDescription(expect.stringContaining(reason()));
		await user.click(locked);
		expect(locked).toBeChecked();

		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('shows and sends the sent ticks again after the way back from Stripe', async () => {
		const { user, api } = await failedPayment({ data: { checkout_url: '#stripe' } });
		// The redirect emptied the cart; the page cache brings the page back.
		await waitFor(() => expect(api.cart.isEmpty).toBe(true));

		api.cart.setQuantity(api.tiers[0], 2);
		await api.flow.handleCartBuy();
		await screen.findByRole('dialog');

		expect(tierBox()).toBeChecked();
		expect(tierBox()).toHaveAttribute('aria-disabled', 'true');
		expect(eventBox()).toBeChecked();
		expect(eventBox()).toHaveAttribute('aria-disabled', 'true');
		expect(screen.getByRole('checkbox', { name: 'Rule t2' })).not.toBeChecked();
		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		// Same fingerprint: the ticks alone never start a second reservation.
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('unlocks and unticks when the server says that the reservation is gone', async () => {
		const { user, api } = await failedPayment();
		session.mockResolvedValue(sessionFails(404));

		await user.click(payButton());

		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		await waitFor(() => expect(api.flow.isProcessing).toBe(false));
		// The old ticks never start a new reservation.
		expect(checkout).toHaveBeenCalledTimes(1);
		expect(await screen.findByText(m['eventPage.paymentStartFailedExpired']())).toBeInTheDocument();
		expect(api.flow.checkboxes.locked).toBeNull();
		expect(tierBox()).not.toHaveAttribute('aria-disabled');
		expect(tierBox()).not.toBeChecked();
		expect(eventBox()).not.toBeChecked();

		// Another "Pay" asks for the ticks first.
		await user.click(payButton());
		expect(tierBox()).toHaveAttribute('aria-invalid', 'true');
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('unlocks when the new reservation expires before the payment starts', async () => {
		const { api } = await failedPayment(sessionFails(404));
		expect(api.flow.checkboxes.locked).toBeNull();
		expect(tierBox()).not.toBeChecked();
	});

	if (isAuthenticated) {
		const status = (...pending: string[]) => ({
			data: {
				can_purchase_more: true,
				tickets: pending.map((paymentId) => ({
					id: paymentId,
					status: 'pending',
					payment: { id: paymentId },
					tier: { payment_method: 'online' }
				}))
			}
		});
		const gone = { error: { detail: 'gone' }, response: { status: 404 } };

		it.each([
			['"Cancel"', 'handleCancelReservation', { data: {} }],
			['"Cancel" (404)', 'handleCancelReservation', gone],
			['"Resume Payment" (404)', 'handleResumePayment', gone]
		] as const)('unlocks after %s when no online payment is left', async (_n, action, answer) => {
			sdk.eventpublicdiscoveryCancelCheckout.mockResolvedValue(answer);
			sdk.eventpublicdiscoveryResumeCheckout.mockResolvedValue(answer);
			// Tickets that no online payment holds do not keep the lock.
			const other = status('paid', 'offline').data;
			other.tickets[0].status = 'active';
			other.tickets[1].tier.payment_method = 'offline';
			sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue({ data: other });
			const { api } = await failedPayment();

			api.tickets[action]('payment-b');

			await waitFor(() => expect(api.flow.checkboxes.locked).toBeNull());
			expect(tierBox()).not.toBeChecked();
			expect(eventBox()).not.toBeChecked();
		});

		/** Runs the action and waits for its error or success toast. */
		async function settle(
			api: HarnessApi,
			action: 'handleCancelReservation' | 'handleResumePayment'
		) {
			api.tickets[action]('payment-a');
			await waitFor(() =>
				expect(toast.success.mock.calls.length + toast.error.mock.calls.length).toBeGreaterThan(1)
			);
		}

		it.each([
			['cancel of another payment', 'handleCancelReservation', { data: {} }],
			['failed cancel', 'handleCancelReservation', gone],
			['failed "Resume Payment"', 'handleResumePayment', gone]
		] as const)('stays locked after a %s with one payment left', async (_n, action, answer) => {
			sdk.eventpublicdiscoveryCancelCheckout.mockResolvedValue(answer);
			sdk.eventpublicdiscoveryResumeCheckout.mockResolvedValue(answer);
			sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue(status('payment-b'));
			const { api } = await failedPayment();

			await settle(api, action);

			expectLocked();
			expect(api.flow.checkboxes.locked).not.toBeNull();
		});

		it.each([
			['cancel', 'handleCancelReservation', { data: {} }],
			['failed cancel', 'handleCancelReservation', gone],
			['failed "Resume Payment"', 'handleResumePayment', gone]
		] as const)(
			'releases nothing when the refresh fails after a %s',
			async (_n, action, answer) => {
				sdk.eventpublicdiscoveryCancelCheckout.mockResolvedValue(answer);
				sdk.eventpublicdiscoveryResumeCheckout.mockResolvedValue(answer);
				sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue({ error: { detail: 'down' } });
				const { api } = await failedPayment();

				await settle(api, action);

				expectLocked();
			}
		);

		// The ticket window opens with the sheet closed.
		it.each(['discount code', 'billing info'] as const)(
			'unticks after a cancel with the sheet closed, when the purchase had a %s',
			async (kind) => {
				sdk.eventpublicdiscoveryCancelCheckout.mockResolvedValue({ data: {} });
				sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue(status());
				sdk.eventpublicticketsValidateDiscount.mockResolvedValue({ data: { valid: true } });
				checkout.mockResolvedValue(reserved);
				session.mockResolvedValue(sessionFails(500));
				const user = userEvent.setup();
				const api = await openSheet({
					isAuthenticated,
					tierBoxes: [box('t1'), box('t2', false)],
					invoicing: true
				});
				if (kind === 'discount code') {
					await user.click(screen.getByRole('button', { name: m['cartSheet.discountSection']() }));
					await user.type(
						screen.getByRole('textbox', { name: m['cartSheet.discountSection']() }),
						'SAVE{Enter}'
					);
					await waitFor(() => expect(api.flow.checkboxes.inputs.discountCode).toBe('SAVE'));
				} else {
					await requestInvoice(user, 'ACME');
				}
				await tickAllAndPay(user);
				await waitFor(() => expect(session).toHaveBeenCalledTimes(1));
				await waitFor(() => expect(api.flow.isProcessing).toBe(false));
				expect(api.flow.checkboxes.locked).not.toBeNull();

				api.flow.showCheckoutSheet = false;
				await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
				await settle(api, 'handleCancelReservation');
				await api.flow.handleCartBuy();
				await screen.findByRole('dialog');

				for (const shown of [tierBox(), eventBox(), optionalBox()]) {
					expect(shown).not.toBeChecked();
					expect(shown).not.toHaveAttribute('aria-disabled');
				}
			}
		);

		it('forgets the discount code of a purchase when the cart is empty', async () => {
			const { api } = await failedPayment();
			api.flow.checkboxes.inputs = { discountCode: 'SAVE', billingInfo: null };
			api.cart.clear();
			await waitFor(() => expect(api.flow.checkboxes.inputs.discountCode).toBe(''));
		});

		it('keeps the ticks of another purchase when the reservation is gone', async () => {
			sdk.eventpublicdiscoveryCancelCheckout.mockResolvedValue({ data: {} });
			sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue(status());
			const { api } = await failedPayment();
			await changePurchase(api);
			expect(tierBox()).toBeChecked();

			await settle(api, 'handleCancelReservation');

			expect(tierBox()).toBeChecked();
			expect(eventBox()).toBeChecked();
			// The held purchase is not locked any more either.
			api.cart.setQuantity(api.tiers[0], 2);
			await tick();
			expectFree();
		});

		it('keeps a reservation that was made while the status was loading', async () => {
			sdk.eventpublicdiscoveryCancelCheckout.mockResolvedValue({ data: {} });
			let answer: (value: unknown) => void = () => undefined;
			sdk.eventpublicattendanceGetMyEventStatus.mockReturnValue(
				new Promise((resolve) => (answer = resolve))
			);
			const { user, api } = await failedPayment();
			api.tickets.handleCancelReservation('payment-a');
			await waitFor(() => expect(sdk.eventpublicattendanceGetMyEventStatus).toHaveBeenCalled());
			await changePurchase(api);
			checkout.mockResolvedValue({
				data: { requires_payment: true, reservation_id: 'res-2' }
			});
			// The session step of the new reservation refreshes the status too.
			sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue(status('payment-a'));
			await user.click(payButton());
			await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
			await waitFor(() => expect(api.flow.isProcessing).toBe(false));

			answer(status());
			await waitFor(() => expect(toast.success).toHaveBeenCalled());

			expect(api.flow.checkboxes.locked).not.toBeNull();
		});
	}
});

// Only an account has a direct "Buy": a guest always goes through the sheet.
describe('direct "Buy" refused', () => {
	it('a refused direct "Buy" opens the sheet with the new box marked', async () => {
		sdk.eventpublicticketsMultiTierCheckout.mockResolvedValue(refusal('checkbox_required', ['e1']));
		reloadReturns([box('e1')], []);
		const api = renderHarness({ isAuthenticated: true, eventBoxes: [], tierBoxes: [] });
		api.cart.setQuantity(api.tiers[0], 1);

		await api.flow.handleCartBuy();

		await screen.findByRole('dialog');
		await waitFor(() => expect(eventBox()).toHaveFocus());
		expect(eventBox()).toHaveAttribute('aria-invalid', 'true');
		expect(screen.getByText(m['checkboxes.updated']())).toBeInTheDocument();
		expect(toast.error).not.toHaveBeenCalled();
	});
});

describe('sign-in in the page', () => {
	it('removes the ticks with the cart', async () => {
		const user = userEvent.setup();
		const api = await openSheet({ isAuthenticated: false });
		await user.click(eventBox());

		auth.isAuthenticated = true;

		await waitFor(() => expect(api.cart.isEmpty).toBe(true));
		expect(api.cart.eventTicks).toEqual({});
	});
});

describe('the sheet', () => {
	it('clears the notice and the marks when it closes', async () => {
		const user = userEvent.setup();
		const api = await openSheet();
		await user.click(payButton());
		api.flow.checkboxes.notice = 'Changed.';

		api.flow.showCheckoutSheet = false;

		await waitFor(() => expect(api.flow.checkboxes.notice).toBeNull());
		expect(api.flow.checkboxes.hasMarks).toBe(false);
	});
});
