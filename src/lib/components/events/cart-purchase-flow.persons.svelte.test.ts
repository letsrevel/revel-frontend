/**
 * Tickets for other people through the whole checkout (#1611): the purchase flow,
 * both controllers and the sheet. Only the API client is a mock.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/svelte';
import { userEvent, type UserEvent } from '@testing-library/user-event';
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
	eventpublicguestGuestCheckoutSession: vi.fn(),
	seriespassSeriesPassCheckoutSession: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn(),
	eventpublicticketsListTiers: vi.fn(),
	eventpublicdiscoveryCancelCheckout: vi.fn(),
	eventpublicattendanceGetMyEventStatus: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	...sdk
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast }));

const auth = $state({ isAuthenticated: true, verified: true });
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get isAuthenticated() {
			return auth.isAuthenticated;
		},
		accessToken: null,
		get user() {
			return auth.isAuthenticated
				? { email: 'buyer@example.org', email_verified: auth.verified }
				: null;
		}
	}
}));

const tier = (over: Partial<TierSchemaWithId> = {}): TierSchemaWithId => ({
	id: 'tier-1',
	event_id: 'event-1',
	name: 'Entry',
	price: '10.00',
	currency: 'EUR',
	total_available: null,
	seat_assignment_mode: 'none',
	payment_method: 'online',
	day_members_allowed: true,
	...over
});

type HarnessApi = Parameters<ComponentProps<typeof CartCheckoutHarness>['onReady']>[0];

interface Setup {
	isAuthenticated?: boolean;
	tiers?: TierSchemaWithId[];
	eventBoxes?: CheckboxSchema[];
	heldTierIds?: string[];
	requireTicketNames?: boolean;
	refreshUserStatus?: () => Promise<void>;
	setShowMyTicketModal?: (open: boolean) => void;
	refreshHasTickets?: () => Promise<boolean | null>;
}

function renderHarness({ isAuthenticated = true, tiers = [tier()], ...rest }: Setup): HarnessApi {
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
				eventBoxes: [],
				tiers,
				...rest,
				onReady: (ready: HarnessApi) => (api = ready)
			}
		}
	});
	if (!api) throw new Error('harness not ready');
	if (!isAuthenticated) {
		api.flow.guestIdentity.email = 'guest@example.org';
		api.flow.guestIdentity.firstName = 'Ada';
		api.flow.guestIdentity.lastName = 'Lovelace';
	}
	return api;
}

/** `quantity` tickets of each tier, then "Buy". */
async function openSheet(setup: Setup & { quantity?: number } = {}) {
	const api = renderHarness(setup);
	for (const t of api.tiers) api.cart.setQuantity(t, setup.quantity ?? 2);
	await api.flow.handleCartBuy();
	await screen.findByRole('dialog');
	return api;
}

const fieldsets = () =>
	screen
		.queryAllByRole('group')
		.filter(
			(group) => group.tagName === 'FIELDSET' && within(group).queryAllByRole('textbox').length > 0
		);
const fieldset = (number: number, nth = 0) =>
	screen.getAllByRole('group', { name: m['dayMember.personNumber']({ number }) })[nth];
const nameOf = (number: number, nth = 0) =>
	within(fieldset(number, nth)).getByRole('textbox', { name: m['dayMember.personName']() });
const emailOf = (number: number, nth = 0) =>
	within(fieldset(number, nth)).getByRole('textbox', { name: m['dayMember.personEmail']() });
const ownBox = () => screen.getByRole('checkbox', { name: m['dayMember.ownTicket']() });
const holderName = m['cartSheet.nameLabel']({ index: 1 });
const payButton = () => screen.getByRole('button', { name: m['cartSheet.payNow']() });

async function type(user: UserEvent, number: number, name: string, email: string, nth = 0) {
	await user.type(nameOf(number, nth), name);
	await user.type(emailOf(number, nth), email);
}

const bob = { full_name: 'Bob Stone', email: 'bob@example.org' };
const cyd = { full_name: 'Cyd Lane', email: 'cyd@example.org' };

const reserved = { data: { requires_payment: true, reservation_id: 'res-1' } };
const sessionFails = (status: number) => ({ error: { detail: 'no' }, response: { status } });
const refusal = (code: string, index: number | null = 1, status = 400) => ({
	error: { detail: `Server: ${code}`, code, tier_id: 'tier-1', index },
	response: { status }
});

beforeEach(() => {
	vi.clearAllMocks();
	auth.verified = true;
	sdk.eventpublicticketsCheckoutSession.mockResolvedValue(sessionFails(500));
	sdk.eventpublicguestGuestCheckoutSession.mockResolvedValue(sessionFails(500));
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
] as const)('tickets for other people (%s)', (_who, isAuthenticated, checkout, session) => {
	const bodyOf = (call = 0) => checkout.mock.calls[call][0].body;
	const ticketsOf = (call = 0) => bodyOf(call).items[0].tickets;
	beforeEach(() => {
		checkout.mockResolvedValue(reserved);
	});

	it('direct "Buy" opens the sheet and asks for each other person', async () => {
		await openSheet({ isAuthenticated, quantity: 3 });
		expect(ownBox()).toBeChecked();
		expect(fieldsets()).toHaveLength(2);
		expect(screen.getByText(m['dayMember.personDataHint']())).toBeInTheDocument();
		expect(checkout).not.toHaveBeenCalled();
	});

	it.each([true, false])(
		'tells every guest what the person sees about them, and no other buyer (names asked: %s)',
		async (requireTicketNames) => {
			await openSheet({ isAuthenticated, quantity: 2, requireTicketNames });
			expect(screen.getByText(m['dayMember.personDataHint']())).toBeInTheDocument();
			const info = screen.queryByRole('button', { name: m['dayMember.guestEmailShownLabel']() });
			if (isAuthenticated) {
				expect(info).not.toBeInTheDocument();
				return;
			}
			expect(info).toHaveAccessibleDescription(m['dayMember.guestEmailShown']());
			const user = userEvent.setup();
			await user.click(info as HTMLElement);
			await screen.findByTestId('info-tip');
			// Escape closes the tooltip only: the sheet and its input stay.
			await user.keyboard('{Escape}');
			await waitFor(() => expect(screen.queryByTestId('info-tip')).not.toBeInTheDocument());
			expect(screen.getByRole('dialog')).toBeInTheDocument();
		}
	);

	it('lets the buyer take one ticket for another person', async () => {
		const user = userEvent.setup();
		await openSheet({ isAuthenticated, quantity: 1 });
		expect(fieldsets()).toHaveLength(0);
		await user.click(ownBox());
		await type(user, 1, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());
		await waitFor(() => expect(checkout).toHaveBeenCalledOnce());
		expect(ticketsOf()).toEqual([{ day_member: bob }]);
	});

	it('sends the own ticket and the others', async () => {
		const user = userEvent.setup();
		await openSheet({ isAuthenticated, quantity: 3 });
		await type(user, 2, ' Bob Stone ', 'bob@example.org');
		await type(user, 3, 'Cyd Lane', 'cyd@example.org');
		await user.click(payButton());
		await waitFor(() => expect(checkout).toHaveBeenCalledOnce());
		expect(ticketsOf()).toEqual([{}, { day_member: bob }, { day_member: cyd }]);
	});

	it('sends a person for every ticket when the own ticket is off', async () => {
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });
		await user.click(ownBox());
		await type(user, 1, 'Bob Stone', 'bob@example.org');
		await type(user, 2, 'Cyd Lane', 'cyd@example.org');
		await user.click(payButton());
		await waitFor(() => expect(checkout).toHaveBeenCalledOnce());
		expect(ticketsOf()).toEqual([{ day_member: bob }, { day_member: cyd }]);
	});

	it('asks a holder name only for the own ticket', async () => {
		const user = userEvent.setup();
		await openSheet({ isAuthenticated, requireTicketNames: true });
		expect(screen.getAllByPlaceholderText(holderName)).toHaveLength(1);
		await user.click(ownBox());
		expect(screen.queryByPlaceholderText(holderName)).not.toBeInTheDocument();
		await user.click(ownBox());

		// A guest's own name is already there.
		await user.clear(screen.getByPlaceholderText(holderName));
		await user.type(screen.getByPlaceholderText(holderName), 'Ada');
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());
		await waitFor(() => expect(checkout).toHaveBeenCalledOnce());
		expect(ticketsOf()).toEqual([{ guest_name: 'Ada' }, { day_member: bob }]);
	});

	it('marks all errors, moves the focus to the first and sends nothing', async () => {
		const user = userEvent.setup();
		await openSheet({ isAuthenticated, quantity: 3 });
		await user.click(payButton());
		expect(nameOf(2)).toHaveAttribute('aria-invalid', 'true');
		expect(emailOf(3)).toHaveAttribute('aria-invalid', 'true');
		await waitFor(() => expect(nameOf(2)).toHaveFocus());
		await user.type(nameOf(2), 'B');
		expect(nameOf(2)).not.toHaveAttribute('aria-invalid');
		expect(emailOf(2)).toHaveAttribute('aria-invalid', 'true');
		expect(checkout).not.toHaveBeenCalled();
	});

	it('refuses the buyer’s own email', async () => {
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });
		await type(user, 2, 'Bob Stone', isAuthenticated ? 'Buyer@example.org' : 'guest@example.org');
		await user.click(payButton());
		expect(screen.getByText(m['dayMember.errorIsBuyer']())).toBeInTheDocument();
		expect(checkout).not.toHaveBeenCalled();
	});

	it('refuses an email used on two tiers, at the later one', async () => {
		const user = userEvent.setup();
		await openSheet({
			isAuthenticated,
			tiers: [tier(), tier({ id: 'tier-2', name: 'Late' })]
		});
		await type(user, 2, 'Bob Stone', 'bob@example.org', 0);
		await type(user, 2, 'Cyd Lane', 'BOB@example.org', 1);
		await user.click(payButton());
		expect(emailOf(2, 0)).not.toHaveAttribute('aria-invalid');
		expect(emailOf(2, 1)).toHaveAccessibleDescription(m['dayMember.errorDuplicate']());
		expect(checkout).not.toHaveBeenCalled();
	});

	it.each([
		['day_member_required', 400, () => m['dayMember.errorNameRequired']()],
		[
			'day_member_duplicate',
			409,
			() =>
				isAuthenticated
					? m['dayMember.errorDuplicateHeld']()
					: m['dayMember.errorDuplicateHeldGuest']()
		],
		['day_member_is_buyer', 400, () => m['dayMember.errorIsBuyer']()],
		['day_member_declined', 400, () => m['dayMember.errorDeclined']()],
		['day_member_refused', 400, () => m['dayMember.errorRefused']()],
		['day_member_limit', 429, () => m['dayMember.errorLimit']()]
	])('shows %s at its field and keeps the values', async (code, status, text) => {
		checkout.mockResolvedValue(refusal(code, 1, status));
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());

		expect(await within(fieldset(2)).findByText(text())).toBeInTheDocument();
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		expect(nameOf(2)).toHaveValue('Bob Stone');
		expect(emailOf(2)).toHaveValue('bob@example.org');
		expect(screen.queryByText(`Server: ${code}`)).not.toBeInTheDocument();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('moves the focus to a refusal of the whole person, and drops it on an edit', async () => {
		checkout.mockResolvedValue(refusal('day_member_refused', 1, 400));
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());
		const text = await within(fieldset(2)).findByText(m['dayMember.errorRefused']());
		expect(text).toHaveTextContent(/contact the organizer or buy their own ticket/);
		expect(text).not.toHaveTextContent(/ban|blacklist/i);
		await waitFor(() => expect(text).toHaveFocus());
		await waitFor(() => expect(nameOf(2)).toBeEnabled());
		await user.type(nameOf(2), 'x');
		expect(screen.queryByText(m['dayMember.errorRefused']())).not.toBeInTheDocument();
	});

	it('reloads the tiers when other people are not allowed now', async () => {
		checkout.mockResolvedValue(refusal('day_member_not_allowed'));
		sdk.eventpublicdetailsGetEvent.mockResolvedValue({ data: { checkboxes: [] } });
		sdk.eventpublicticketsListTiers.mockResolvedValue({
			data: [{ id: 'tier-1', day_members_allowed: false }]
		});
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());

		await waitFor(() => expect(fieldsets()).toHaveLength(0));
		expect(await screen.findByText('Server: day_member_not_allowed')).toBeInTheDocument();
	});

	it('tells a buyer with an unverified address to verify it', async () => {
		auth.verified = false;
		checkout.mockResolvedValue(refusal('day_member_not_allowed'));
		sdk.eventpublicdetailsGetEvent.mockResolvedValue({ data: { checkboxes: [] } });
		sdk.eventpublicticketsListTiers.mockResolvedValue({
			data: [{ id: 'tier-1', day_members_allowed: true }]
		});
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());
		// A guest has no account to verify, so the general text stays.
		const texts = [m['dayMember.errorNotAllowed'](), m['dayMember.errorVerifyEmail']()];
		const [shown, hidden] = isAuthenticated ? texts.reverse() : texts;
		expect(fieldset(2)).toContainElement(await screen.findByText(shown));
		expect(screen.queryByText(hidden)).not.toBeInTheDocument();
	});

	it('leaves an unknown code to the normal failure', async () => {
		checkout.mockResolvedValue(refusal('day_member_from_the_future'));
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());
		await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
		expect(emailOf(2)).not.toHaveAttribute('aria-invalid');
	});

	/** A payment that is held: the reservation exists, the session step failed. */
	async function holdPayment(user: UserEvent, setup: Setup = {}) {
		const api = await openSheet({ isAuthenticated, ...setup });
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledOnce());
		// The request is over, and the field is still disabled: it is the lock.
		await waitFor(() => expect(payButton()).toBeEnabled());
		expect(emailOf(2)).toBeDisabled();
		return api;
	}

	it('locks the people without any checkbox, and resumes with the same values', async () => {
		const user = userEvent.setup();
		const api = await holdPayment(user);
		expect(screen.getByText(m['dayMember.lockedPersons']())).toBeInTheDocument();
		expect(nameOf(2)).toBeDisabled();
		expect(ownBox()).toBeDisabled();

		// A write behind the disabled fields changes neither the view nor the request.
		api.cart.setPerson('tier-1', 1, { fullName: 'Eve', email: 'eve@example.org' });
		api.cart.setOwnTicket('tier-1', false);
		expect(emailOf(2)).toHaveValue('bob@example.org');
		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		expect(checkout).toHaveBeenCalledOnce();
	});

	it('locks only the same purchase, also after another quantity and other typed people', async () => {
		const user = userEvent.setup();
		const api = await holdPayment(user);
		api.cart.setQuantity(api.tiers[0], 3);
		await waitFor(() => expect(nameOf(2)).toBeEnabled());
		await user.clear(nameOf(2));
		await user.type(nameOf(2), 'Eve Other');
		await user.click(ownBox());

		api.cart.setQuantity(api.tiers[0], 2);
		await waitFor(() => expect(nameOf(2)).toBeDisabled());
		expect(nameOf(2)).toHaveValue('Bob Stone');
		expect(ownBox()).toBeChecked();
		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		expect(checkout).toHaveBeenCalledOnce();
	});

	it('keeps the people typed after a release', async () => {
		const user = userEvent.setup();
		const api = await holdPayment(user);
		// The buyer built the cart again: the view shows the locked person.
		api.cart.clear();
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		api.cart.setQuantity(api.tiers[0], 2);
		await api.flow.handleCartBuy();
		await waitFor(() => expect(emailOf(2)).toHaveValue('bob@example.org'));

		session.mockResolvedValue(sessionFails(404));
		await user.click(payButton());
		await waitFor(() => expect(emailOf(2)).toBeEnabled());
		expect(emailOf(2)).toHaveValue('bob@example.org');
		expect(checkout).toHaveBeenCalledOnce();
	});

	const place = (ticket: number, field: string, item: number | string = 0) => ({
		type: 'value_error',
		loc: ['body', 'payload', 'items', item, 'tickets', ticket, 'day_member', field],
		msg: 'Server says no'
	});
	const invalid = (...detail: unknown[]) => ({ error: { detail }, response: { status: 422 } });

	it('shows a 422 for a person at its fields', async () => {
		checkout.mockResolvedValue(invalid(place(1, 'email'), place(2, 'full_name')));
		const user = userEvent.setup();
		await openSheet({ isAuthenticated, quantity: 3 });
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await type(user, 3, 'Cyd Lane', 'cyd@example.org');
		await user.click(payButton());

		await waitFor(() =>
			expect(emailOf(2)).toHaveAccessibleDescription(m['dayMember.errorEmailInvalid']())
		);
		expect(nameOf(3)).toHaveAccessibleDescription(m['dayMember.errorNameInvalid']());
		expect(nameOf(2)).not.toHaveAttribute('aria-invalid');
		await waitFor(() => expect(emailOf(2)).toHaveFocus());
		expect(screen.queryByText('Server says no')).not.toBeInTheDocument();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('leaves a 422 for another location as it is', async () => {
		checkout.mockResolvedValue(
			invalid({ type: 'x', loc: ['body', 'payload', 'discount_code'], msg: 'Server says no' })
		);
		const user = userEvent.setup();
		await openSheet({ isAuthenticated });
		await type(user, 2, 'Bob Stone', 'bob@example.org');
		await user.click(payButton());
		expect(await screen.findByText('Server says no')).toBeInTheDocument();
		expect(emailOf(2)).not.toHaveAttribute('aria-invalid');
	});

	it('says why when other people are refused for the own ticket of a closed tier', async () => {
		checkout.mockResolvedValue(refusal('day_member_required', 0));
		sdk.eventpublicdetailsGetEvent.mockResolvedValue({ data: { checkboxes: [] } });
		sdk.eventpublicticketsListTiers.mockResolvedValue({
			data: [{ id: 'tier-1', day_members_allowed: false }]
		});
		const user = userEvent.setup();
		// No sheet for this cart of an account: "Buy" sends at once.
		const api = renderHarness({ isAuthenticated, tiers: [tier({ day_members_allowed: false })] });
		api.cart.setQuantity(api.tiers[0], 2);
		await api.flow.handleCartBuy();
		if (!isAuthenticated) await user.click(await screen.findByRole('button', { name: /pay/i }));
		expect(await screen.findByText('Server: day_member_required')).toBeInTheDocument();
		expect(sdk.eventpublicticketsListTiers).toHaveBeenCalled();
	});

	/** Held for 2 with Bob; then 3 tickets, and the API finds Bob on the held one. */
	async function refusedAsHeld(user: UserEvent, setup: Setup = {}) {
		const api = await holdPayment(user, setup);
		api.cart.setQuantity(api.tiers[0], 3);
		await waitFor(() => expect(nameOf(2)).toBeEnabled());
		await type(user, 3, 'Cyd Lane', 'cyd@example.org');
		checkout.mockResolvedValue(refusal('day_member_duplicate', 1, 409));
		await user.click(payButton());
		await waitFor(() => expect(emailOf(2)).toHaveAttribute('aria-invalid', 'true'));
		await waitFor(() => expect(payButton()).toBeEnabled());
		return api;
	}
	const showTickets = () => screen.queryByRole('button', { name: m['dayMember.showMyTickets']() });

	it('gives the way out of a person on the held tickets', async () => {
		const calls: string[] = [];
		const user = userEvent.setup();
		const api = await refusedAsHeld(user, {
			refreshHasTickets: async () => (calls.push('refresh'), true),
			setShowMyTicketModal: (open) => void calls.push(`window ${open}`)
		});
		if (!isAuthenticated) {
			expect(emailOf(2)).toHaveAccessibleDescription(m['dayMember.errorDuplicateHeldGuest']());
			expect(showTickets()).not.toBeInTheDocument();
			return;
		}
		expect(emailOf(2)).toHaveAccessibleDescription(m['dayMember.errorDuplicateHeld']());
		await waitFor(() => expect(emailOf(2)).toHaveFocus());
		await user.tab();
		expect(showTickets()).toHaveFocus();
		expect(showTickets()).toHaveClass('min-h-11');
		calls.length = 0;
		await user.keyboard('{Enter}');

		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(calls).toEqual(['refresh', 'window true']);
		expect(api.cart.groups[0].persons[1].email).toBe('bob@example.org');
		expect(api.cart.groups[0].persons[2].email).toBe('cyd@example.org');
	});

	it.runIf(isAuthenticated)('opens no empty ticket window', async () => {
		const open = vi.fn();
		const refresh = vi.fn(async () => false);
		const user = userEvent.setup();
		await refusedAsHeld(user, { refreshHasTickets: refresh, setShowMyTicketModal: open });
		await user.click(screen.getByRole('button', { name: m['dayMember.showMyTickets']() }));
		await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
		expect(open).not.toHaveBeenCalled();
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		// The held ticket is gone: the buyer can pay again.
		await waitFor(() => expect(showTickets()).not.toBeInTheDocument());
		expect(emailOf(2)).not.toHaveAttribute('aria-invalid');
	});

	it.runIf(isAuthenticated)('keeps the refusal when the tickets cannot be read', async () => {
		const open = vi.fn();
		const user = userEvent.setup();
		await refusedAsHeld(user, {
			refreshHasTickets: async () => null,
			setShowMyTicketModal: open
		});
		toast.error.mockClear();
		await user.click(screen.getByRole('button', { name: m['dayMember.showMyTickets']() }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
		expect(open).not.toHaveBeenCalled();
		expect(showTickets()).toBeInTheDocument();
		expect(emailOf(2)).toHaveAttribute('aria-invalid', 'true');
	});

	describe.runIf(isAuthenticated)('"Show my tickets" with the status of the server', () => {
		const heldTicket = {
			id: 'ticket-a',
			status: 'pending',
			payment: { id: 'payment-a' },
			tier: { payment_method: 'online' }
		};

		/** Refused with 3 tickets, "Show my tickets", then back to the 2 held tickets. */
		async function showThenGoBack(user: UserEvent, status: unknown) {
			sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue(status);
			let refreshed: Promise<boolean | null> | undefined;
			const api: HarnessApi = await refusedAsHeld(user, {
				refreshHasTickets: () => (refreshed = api.tickets.refreshHasTickets())
			});
			await user.click(screen.getByRole('button', { name: m['dayMember.showMyTickets']() }));
			await waitFor(() => expect(refreshed).toBeDefined());
			await refreshed;
			api.cart.setQuantity(api.tiers[0], 2);
			await waitFor(() => expect(fieldsets()).toHaveLength(1));
			return api;
		}

		it('releases a reservation that is gone: the next "Pay" makes a new one', async () => {
			const user = userEvent.setup();
			await showThenGoBack(user, { data: { can_purchase_more: true, tickets: [] } });
			expect(emailOf(2)).toBeEnabled();
			expect(emailOf(2)).toHaveValue('bob@example.org');

			checkout.mockResolvedValue(reserved);
			await user.click(payButton());
			// The held one, the refused one and the new one.
			await waitFor(() => expect(checkout).toHaveBeenCalledTimes(3));
		});

		it.each([
			['the request fails', { error: { detail: 'down' } }],
			['an online payment is pending', { data: { can_purchase_more: true, tickets: [heldTicket] } }]
		])('keeps the reservation when %s', async (_name, status) => {
			const user = userEvent.setup();
			const api = await showThenGoBack(user, status);
			expect(api.flow.checkboxes.locked).not.toBeNull();
			expect(emailOf(2)).toBeDisabled();
		});
	});

	it('drops the message when the email changes', async () => {
		const user = userEvent.setup();
		await refusedAsHeld(user);
		await user.type(emailOf(2), 'x');
		expect(emailOf(2)).not.toHaveAttribute('aria-invalid');
		expect(showTickets()).not.toBeInTheDocument();
	});

	it('pays the held reservation after going back to its quantity', async () => {
		const user = userEvent.setup();
		const api = await refusedAsHeld(user);
		api.cart.setQuantity(api.tiers[0], 2);
		await waitFor(() => expect(emailOf(2)).toBeDisabled());
		await user.click(payButton());
		await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
		// The held one and the refused one: no third reservation.
		expect(checkout).toHaveBeenCalledTimes(2);
	});

	it('writes nothing about a person to storage', async () => {
		const set = vi.spyOn(Storage.prototype, 'setItem');
		const user = userEvent.setup();
		await holdPayment(user);
		const written = JSON.stringify([set.mock.calls, { ...localStorage }, { ...sessionStorage }]);
		expect(written).not.toMatch(/Bob|bob@/);
		expect(window.location.href).not.toMatch(/Bob|bob/);
		set.mockRestore();
	});
});

describe('the own ticket', () => {
	beforeEach(() => {
		sdk.eventpublicticketsMultiTierCheckout.mockResolvedValue(reserved);
	});

	it('starts off with the reason when the buyer already holds one', async () => {
		await openSheet({ heldTierIds: ['tier-1'] });
		expect(ownBox()).not.toBeChecked();
		expect(ownBox()).toHaveAccessibleDescription(m['dayMember.ownTicketHeldHint']());
		expect(fieldsets()).toHaveLength(2);
	});

	it('is turned off when the API says that the buyer holds one', async () => {
		const user = userEvent.setup();
		sdk.eventpublicticketsMultiTierCheckout.mockResolvedValue(refusal('day_member_required', 0));
		await openSheet({ quantity: 1 });
		expect(ownBox()).toBeChecked();
		await user.click(payButton());

		await waitFor(() => expect(ownBox()).not.toBeChecked());
		expect(screen.getByRole('alert')).toHaveTextContent(m['dayMember.errorOwnTicketHeld']());
		expect(fieldsets()).toHaveLength(1);
		await waitFor(() => expect(ownBox()).toHaveFocus());
	});
});

describe('a cancelled reservation', () => {
	beforeEach(() => {
		sdk.eventpublicticketsMultiTierCheckout.mockResolvedValue(reserved);
		sdk.eventpublicdiscoveryCancelCheckout.mockResolvedValue({ data: {} });
		sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue({
			data: { can_purchase_more: true, tickets: [] }
		});
	});

	async function held(user: UserEvent) {
		const api = await openSheet();
		await type(user, 2, 'Anna Berg', 'anna@example.org');
		await user.click(payButton());
		await waitFor(() => expect(payButton()).toBeEnabled());
		return api;
	}

	it('keeps the people typed for another purchase', async () => {
		const user = userEvent.setup();
		const api = await held(user);
		api.cart.setQuantity(api.tiers[0], 3);
		await waitFor(() => expect(emailOf(2)).toBeEnabled());
		await user.clear(nameOf(2));
		await user.type(nameOf(2), 'Bea Fox');
		await user.click(ownBox());

		api.tickets.handleCancelReservation('payment-a');
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(api.cart.groups[0].persons[1].fullName).toBe('Bea Fox');
		expect(api.cart.groups[0].ownTicket).toBe(false);
	});

	it('unlocks the fields with the sent people in a cart built again', async () => {
		const user = userEvent.setup();
		const api = await held(user);
		api.cart.clear();
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		api.cart.setQuantity(api.tiers[0], 2);
		await api.flow.handleCartBuy();
		await waitFor(() => expect(emailOf(2)).toBeDisabled());

		api.tickets.handleCancelReservation('payment-a');
		await waitFor(() => expect(emailOf(2)).toBeEnabled());
		expect(emailOf(2)).toHaveValue('anna@example.org');
	});
});

describe('a tier without other people', () => {
	it.each([undefined, false])(
		'shows nothing and sends the same bytes as before (%s)',
		async (flag) => {
			sdk.eventpublicticketsMultiTierCheckout.mockResolvedValue(reserved);
			const user = userEvent.setup();
			await openSheet({ tiers: [tier({ day_members_allowed: flag })], requireTicketNames: true });
			expect(
				screen.queryByRole('checkbox', { name: m['dayMember.ownTicket']() })
			).not.toBeInTheDocument();
			expect(fieldsets()).toHaveLength(0);
			const names = [1, 2].map((index) =>
				screen.getByPlaceholderText(m['cartSheet.nameLabel']({ index }))
			);
			await user.type(names[0], 'Ada');
			await user.type(names[1], 'Bob');
			await user.click(payButton());
			await waitFor(() => expect(sdk.eventpublicticketsMultiTierCheckout).toHaveBeenCalled());
			expect(
				JSON.stringify(sdk.eventpublicticketsMultiTierCheckout.mock.calls[0][0].body.items)
			).toBe('[{"tier_id":"tier-1","tickets":[{"guest_name":"Ada"},{"guest_name":"Bob"}]}]');
		}
	);
});
