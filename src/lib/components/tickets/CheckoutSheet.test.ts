/**
 * Single-ticket holder-name pre-fill (PR #1115). While the sheet is open, the
 * event requires ticket names and the cart holds exactly one ticket, the lone
 * holder-name field is pre-filled with the buyer's name: the profile name for
 * an authenticated buyer, the typed first/last name for a guest. It only ever
 * overwrites an empty field or its own previous prefill. A guest's name also
 * goes on the first own ticket of a larger cart.
 */
import { render, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, afterEach } from 'vitest';
const toastInfo = vi.hoisted(() => vi.fn());
vi.mock('svelte-sonner', () => ({ toast: { info: toastInfo, success: vi.fn(), error: vi.fn() } }));
import CheckoutSheet from './CheckoutSheet.svelte';
import { GuestAccountRequiredError } from '../events/guest-cart-checkout-controller.svelte';
import { EventCart } from './cart.svelte';
import { CartSeatHoldRegistry } from './cart-seat-registry.svelte';
import { GuestIdentity } from './guest-identity.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';
import * as m from '$lib/paraglide/messages.js';

const EVENT_ID = '11111111-1111-1111-1111-111111111111';

const freeTier: TierSchemaWithId = {
	id: 'tier-free',
	event_id: EVENT_ID,
	name: 'Free Entry',
	price: '0.00',
	currency: 'EUR',
	total_available: null,
	seat_assignment_mode: 'none',
	payment_method: 'free',
	allow_user_cancellation: false
};

// #1770: one ticket that admits two people.
const groupTier: TierSchemaWithId = {
	...freeTier,
	id: 'tier-group',
	name: 'Couples Entry',
	people_per_ticket: 2,
	require_guest_names: true
};

function makeCart(quantity: number, tier: TierSchemaWithId = freeTier): EventCart {
	const cart = new EventCart({ remainingFor: () => undefined, eventRemaining: () => null });
	cart.setQuantity(tier, quantity);
	return cart;
}

interface Opts {
	quantity?: number;
	tier?: TierSchemaWithId;
	requireTicketNames?: boolean;
	isAuthenticated?: boolean;
	buyerName?: string;
	identity?: GuestIdentity;
	open?: boolean;
	turnstileSiteKey?: string | null;
	onConfirm?: (opts: Record<string, unknown>) => Promise<void>;
	wouldResume?: () => boolean;
	waivesPurchase?: boolean;
	tierPrice?: string;
}

function renderSheet(opts: Opts = {}) {
	const { quantity = 1, requireTicketNames = true, isAuthenticated = true, open = true } = opts;
	const cart = makeCart(quantity, opts.tier);
	const utils = render(CheckoutSheet, {
		props: {
			open,
			cart,
			eventId: EVENT_ID,
			requireTicketNames,
			isAuthenticated,
			authToken: isAuthenticated ? 'tok' : null,
			organizationSlug: 'acme',
			isProcessing: false,
			purchaseError: null,
			onConfirm: opts.onConfirm ?? vi.fn().mockResolvedValue(undefined),
			registry: new CartSeatHoldRegistry(),
			identity: opts.identity,
			buyerName: opts.buyerName,
			turnstileSiteKey: opts.turnstileSiteKey,
			wouldResume: opts.wouldResume,
			waivesPurchase: opts.waivesPurchase
		}
	});
	return { cart, ...utils };
}

const holderInput = (index = 1) =>
	screen.getByRole('textbox', { name: m['cartSheet.nameLabel']({ index }) });

describe('CheckoutSheet single-ticket holder name pre-fill', () => {
	it('pre-fills the lone holder name with the authenticated buyer name', () => {
		const { cart } = renderSheet({ buyerName: 'Ada Lovelace' });

		expect(holderInput()).toHaveValue('Ada Lovelace');
		expect(cart.groups[0].guestNames[0]).toBe('Ada Lovelace');
	});

	it('keeps what the buyer types instead of the pre-fill', async () => {
		const user = userEvent.setup();
		const { cart } = renderSheet({ buyerName: 'Ada Lovelace' });

		const input = holderInput();
		await user.clear(input);
		await user.type(input, 'Charles Babbage');

		expect(input).toHaveValue('Charles Babbage');
		expect(cart.groups[0].guestNames[0]).toBe('Charles Babbage');
	});

	it('does not instantly refill a field the buyer cleared', async () => {
		const user = userEvent.setup();
		renderSheet({ buyerName: 'Ada Lovelace' });

		const input = holderInput();
		await user.clear(input);

		expect(input).toHaveValue('');
	});

	it('leaves holder names empty for a two-ticket cart', () => {
		const { cart } = renderSheet({ quantity: 2, buyerName: 'Ada Lovelace' });

		expect(holderInput(1)).toHaveValue('');
		expect(holderInput(2)).toHaveValue('');
		expect(cart.groups[0].guestNames.filter(Boolean)).toEqual([]);
	});

	it('pre-fills the holder of ONE group ticket, not the other person (#1770)', () => {
		const { cart } = renderSheet({ tier: groupTier, buyerName: 'Ada Lovelace' });

		expect(screen.getByLabelText(m['groupTickets.buy.leadNameLabel']({ index: 1 }))).toHaveValue(
			'Ada Lovelace'
		);
		expect(
			screen.getByLabelText(m['groupTickets.buy.companionNameLabel']({ person: 2, index: 1 }))
		).toHaveValue('');
		expect(cart.groups[0].guestNames.filter(Boolean)).toEqual(['Ada Lovelace']);
	});

	it('leaves holder names empty for two group tickets', () => {
		const { cart } = renderSheet({ tier: groupTier, quantity: 2, buyerName: 'Ada Lovelace' });

		expect(cart.groups[0].guestNames.filter(Boolean)).toEqual([]);
	});

	it('renders no holder inputs when the event does not require names', () => {
		const { cart } = renderSheet({ requireTicketNames: false, buyerName: 'Ada Lovelace' });

		expect(screen.queryByText(m['cartSheet.namesHeading']())).not.toBeInTheDocument();
		expect(
			screen.queryByRole('textbox', { name: m['cartSheet.nameLabel']({ index: 1 }) })
		).toBeNull();
		expect(cart.groups[0].guestNames.filter(Boolean)).toEqual([]);
	});

	it('does not pre-fill anything when the buyer has no name', () => {
		renderSheet({ buyerName: '   ' });

		expect(holderInput()).toHaveValue('');
	});

	it('does not pre-fill while the sheet is closed', () => {
		const { cart } = renderSheet({ buyerName: 'Ada Lovelace', open: false });

		expect(cart.groups[0].guestNames.filter(Boolean)).toEqual([]);
	});

	describe('guest buyer', () => {
		it('mirrors the typed first and last name until the buyer edits the holder name', async () => {
			const user = userEvent.setup();
			const identity = new GuestIdentity();
			renderSheet({ isAuthenticated: false, identity });

			expect(holderInput()).toHaveValue('');

			await user.type(screen.getByLabelText(m['guest_attendance.first_name_label']()), 'Ada');
			expect(holderInput()).toHaveValue('Ada');

			await user.type(screen.getByLabelText(m['guest_attendance.last_name_label']()), 'Lovelace');
			expect(holderInput()).toHaveValue('Ada Lovelace');

			// The buyer takes over the holder field: later identity edits no longer touch it.
			await user.clear(holderInput());
			await user.type(holderInput(), 'Charles Babbage');
			await user.type(screen.getByLabelText(m['guest_attendance.last_name_label']()), 'X');

			expect(holderInput()).toHaveValue('Charles Babbage');
		});

		it('pre-fills names with spaces as one clean holder name', async () => {
			const user = userEvent.setup();
			renderSheet({ isAuthenticated: false, identity: new GuestIdentity() });

			await user.type(
				screen.getByLabelText(m['guest_attendance.first_name_label']()),
				'Mary Jane '
			);
			await user.type(screen.getByLabelText(m['guest_attendance.last_name_label']()), 'De Luca');

			expect(holderInput()).toHaveValue('Mary Jane De Luca');
		});

		it('fills only the first ticket of a larger cart, and follows a corrected name', async () => {
			const user = userEvent.setup();
			const identity = new GuestIdentity();
			const { cart } = renderSheet({ isAuthenticated: false, identity, quantity: 2 });

			await user.type(screen.getByLabelText(m['guest_attendance.first_name_label']()), 'Ada');
			const lastName = screen.getByLabelText(m['guest_attendance.last_name_label']());
			await user.type(lastName, 'Lovelace');
			expect(cart.groups[0].guestNames).toEqual(['Ada Lovelace', '']);

			await user.clear(lastName);
			await user.type(lastName, 'Byron');
			expect(holderInput(1)).toHaveValue('Ada Byron');
			expect(holderInput(2)).toHaveValue('');
		});

		it('never writes over a name typed on the first ticket of a larger cart', async () => {
			const user = userEvent.setup();
			const identity = new GuestIdentity();
			renderSheet({ isAuthenticated: false, identity, quantity: 2 });

			await user.type(holderInput(1), 'Charles Babbage');
			await user.type(screen.getByLabelText(m['guest_attendance.first_name_label']()), 'Ada');

			expect(holderInput(1)).toHaveValue('Charles Babbage');
			expect(holderInput(2)).toHaveValue('');
		});

		it('fills the lead of the first of two group tickets, no companion', async () => {
			const user = userEvent.setup();
			const { cart } = renderSheet({
				isAuthenticated: false,
				identity: new GuestIdentity(),
				tier: groupTier,
				quantity: 2
			});

			await user.type(screen.getByLabelText(m['guest_attendance.first_name_label']()), 'Ada');

			expect(cart.groups[0].guestNames).toEqual(['Ada', '', '', '']);
		});

		it('follows the own ticket to another tier and back, with the corrected name', async () => {
			const user = userEvent.setup();
			const othersTier = { ...freeTier, id: 'tier-others', day_members_allowed: true };
			const { cart } = renderSheet({
				isAuthenticated: false,
				identity: new GuestIdentity(),
				tier: othersTier
			});
			cart.setQuantity(freeTier, 1);
			const names = () => cart.groups.map((group) => group.guestNames[0] ?? '');
			const lastName = screen.getByLabelText(m['guest_attendance.last_name_label']());
			await user.type(lastName, 'Lovelace');
			expect(names()).toEqual(['Lovelace', '']);

			// The first ticket is now for another person: the name moves to the next own one.
			cart.setOwnTicket(othersTier.id, false);
			await waitFor(() => expect(names()).toEqual(['', 'Lovelace']));
			await user.clear(lastName);
			await user.type(lastName, 'Byron');
			expect(names()).toEqual(['', 'Byron']);

			cart.setOwnTicket(othersTier.id, true);
			await waitFor(() => expect(names()).toEqual(['Byron', '']));
		});

		it('leaves a typed name where it is when the own ticket changes', async () => {
			const user = userEvent.setup();
			const othersTier = { ...freeTier, id: 'tier-others', day_members_allowed: true };
			const { cart } = renderSheet({
				isAuthenticated: false,
				identity: new GuestIdentity(),
				tier: othersTier
			});
			cart.setQuantity(freeTier, 1);
			await user.type(screen.getByLabelText(m['guest_attendance.last_name_label']()), 'Lovelace');
			cart.setGuestName(othersTier.id, 0, 'Charles Babbage');

			cart.setOwnTicket(othersTier.id, false);

			await waitFor(() => expect(cart.groups[1].guestNames[0]).toBe('Lovelace'));
			expect(cart.groups[0].guestNames[0]).toBe('Charles Babbage');
		});

		it('does not use buyerName for a guest', () => {
			renderSheet({ isAuthenticated: false, identity: new GuestIdentity(), buyerName: 'Ada' });

			expect(holderInput()).toHaveValue('');
		});
	});
});

describe('CheckoutSheet "choose another tier" after a members_excluded refusal', () => {
	it('removes the refused non_members lines from the cart and announces it', async () => {
		const user = userEvent.setup();
		const nonMembers = {
			...freeTier,
			id: 'tier-nm',
			name: 'Non-members',
			purchasable_by: 'non_members'
		} as TierSchemaWithId;
		const cart = new EventCart({ remainingFor: () => undefined, eventRemaining: () => null });
		cart.setQuantity(freeTier, 1);
		cart.setQuantity(nonMembers, 2);
		const onChooseAnotherTier = vi.fn();
		render(CheckoutSheet, {
			props: {
				open: true,
				cart,
				eventId: EVENT_ID,
				requireTicketNames: false,
				isAuthenticated: true,
				authToken: 'tok',
				organizationSlug: 'acme',
				isProcessing: false,
				purchaseError: new Error('refused', {
					cause: {
						allowed: false,
						event_id: EVENT_ID,
						reason: 'refused',
						reason_code: 'members_excluded',
						next_step: 'choose_another_tier'
					}
				}),
				onConfirm: vi.fn().mockResolvedValue(undefined),
				registry: new CartSeatHoldRegistry(),
				onChooseAnotherTier
			}
		});

		await user.click(screen.getByTestId('choose-another-tier'));

		expect(cart.groups.map((g) => g.tier.id)).toEqual(['tier-free']);
		expect(toastInfo).toHaveBeenCalledWith(
			m['checkoutSheet.nonMembersTiersRemoved']({ names: 'Non-members' })
		);
		expect(onChooseAnotherTier).toHaveBeenCalledOnce();
	});
});

describe('CheckoutSheet Turnstile (guests)', () => {
	const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };
	afterEach(() => {
		delete window.turnstile;
	});

	function guestIdentity(): GuestIdentity {
		const identity = new GuestIdentity();
		identity.email = 'guest@example.com';
		return identity;
	}

	it('blocks confirm until a token arrives, sends it, then resets the widget', async () => {
		let solve: (token: string) => void = vi.fn();
		api.render.mockImplementation((_el: HTMLElement, opts: { callback: (t: string) => void }) => {
			solve = opts.callback;
			return 'widget-1';
		});
		window.turnstile = api;
		const onConfirm = vi.fn().mockResolvedValue(undefined);
		renderSheet({
			isAuthenticated: false,
			requireTicketNames: false,
			identity: guestIdentity(),
			turnstileSiteKey: 'site-key',
			onConfirm
		});
		const confirm = await screen.findByRole('button', { name: m['cartSheet.claim']() });
		await vi.waitFor(() => expect(api.render).toHaveBeenCalled());
		expect(confirm).toBeDisabled();

		solve('ts-tok');
		await vi.waitFor(() => expect(confirm).toBeEnabled());
		await userEvent.setup().click(confirm);

		expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ turnstileToken: 'ts-tok' }));
		await vi.waitFor(() => expect(api.reset).toHaveBeenCalledWith('widget-1'));
	});

	it('renders no widget for an authenticated buyer', () => {
		renderSheet({ isAuthenticated: true, turnstileSiteKey: 'site-key' });
		expect(screen.queryByTestId('turnstile')).toBeNull();
	});

	it('renders no widget, keeps confirm enabled and sends no token without a site key', async () => {
		const onConfirm = vi.fn().mockResolvedValue(undefined);
		renderSheet({
			isAuthenticated: false,
			requireTicketNames: false,
			identity: guestIdentity(),
			turnstileSiteKey: null,
			onConfirm
		});
		const confirm = screen.getByRole('button', { name: m['cartSheet.claim']() });
		expect(screen.queryByTestId('turnstile')).toBeNull();
		expect(confirm).toBeEnabled();
		await userEvent.setup().click(confirm);
		expect(onConfirm.mock.calls[0][0]).not.toHaveProperty('turnstileToken');
	});

	it('does not require a token when the attempt would resume a held reservation', async () => {
		window.turnstile = api;
		const onConfirm = vi.fn().mockResolvedValue(undefined);
		renderSheet({
			isAuthenticated: false,
			requireTicketNames: false,
			identity: guestIdentity(),
			turnstileSiteKey: 'site-key',
			wouldResume: () => true,
			onConfirm
		});
		const confirm = screen.getByRole('button', { name: m['cartSheet.claim']() });
		expect(confirm).toBeEnabled();
		await userEvent.setup().click(confirm);
		expect(onConfirm.mock.calls[0][0]).not.toHaveProperty('turnstileToken');
	});

	it('still resets the widget when onConfirm rejects', async () => {
		let solve: (token: string) => void = vi.fn();
		api.render.mockImplementation((_el: HTMLElement, opts: { callback: (t: string) => void }) => {
			solve = opts.callback;
			return 'widget-1';
		});
		api.reset.mockClear();
		window.turnstile = api;
		renderSheet({
			isAuthenticated: false,
			requireTicketNames: false,
			identity: guestIdentity(),
			turnstileSiteKey: 'site-key',
			onConfirm: vi.fn().mockRejectedValue(new Error('boom'))
		});
		const confirm = await screen.findByRole('button', { name: m['cartSheet.claim']() });
		await vi.waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('ts-tok');
		await vi.waitFor(() => expect(confirm).toBeEnabled());
		// handleConfirm rethrows the rejection (try/finally, no catch); keep Vitest
		// from failing the run on that expected unhandled rejection.
		const saved = process.listeners('unhandledRejection');
		process.removeAllListeners('unhandledRejection');
		process.on('unhandledRejection', vi.fn());
		try {
			await userEvent.setup().click(confirm);
			await vi.waitFor(() => expect(api.reset).toHaveBeenCalledWith('widget-1'));
			await new Promise((resolve) => setTimeout(resolve, 0));
		} finally {
			process.removeAllListeners('unhandledRejection');
			saved.forEach((l) => process.on('unhandledRejection', l));
		}
	});
});

describe('CheckoutSheet complimentary display (#1530)', () => {
	const paidTier: TierSchemaWithId = {
		...freeTier,
		id: 'tier-paid',
		name: 'Paid',
		price: '20.00',
		payment_method: 'offline'
	};
	const comp = () => m['ticketPrice.complimentary']();

	it('shows Complimentary for one place when an invitation waives the purchase', () => {
		renderSheet({ tier: paidTier, quantity: 1, waivesPurchase: true });
		expect(screen.getAllByText(new RegExp(comp())).length).toBeGreaterThanOrEqual(2);
	});

	it('shows the normal total for two places', () => {
		renderSheet({ tier: paidTier, quantity: 2, waivesPurchase: true });
		expect(screen.queryByText(new RegExp(comp()))).not.toBeInTheDocument();
		expect(screen.getAllByText(/40[.,]00/).length).toBeGreaterThan(0);
	});

	it('shows the normal total without a waiver', () => {
		renderSheet({ tier: paidTier, quantity: 1, waivesPurchase: false });
		expect(screen.queryByText(new RegExp(comp()))).not.toBeInTheDocument();
		expect(screen.getAllByText(/20[.,]00/).length).toBeGreaterThan(0);
	});

	it('shows the normal total for a guest even with a waiver', () => {
		renderSheet({
			tier: paidTier,
			quantity: 1,
			waivesPurchase: true,
			isAuthenticated: false,
			identity: new GuestIdentity()
		});
		expect(screen.queryByText(new RegExp(comp()))).not.toBeInTheDocument();
	});
});

describe('CheckoutSheet guest pronouns', () => {
	const pronounsSelect = () =>
		screen.getByRole('combobox', { name: m['guest_attendance.pronouns_label']() });
	const claim = () => screen.getByRole('button', { name: m['cartSheet.claim']() });

	function renderEmailOnly() {
		const identity = new GuestIdentity();
		identity.email = 'guest@example.com';
		const onConfirm = vi.fn().mockResolvedValue(undefined);
		renderSheet({ isAuthenticated: false, requireTicketNames: false, identity, onConfirm });
		return { identity, onConfirm };
	}

	it('is shown on an email-only event, optional, and takes a suggestion', async () => {
		const user = userEvent.setup();
		const { identity, onConfirm } = renderEmailOnly();

		expect(pronounsSelect()).toHaveAttribute('id', 'cart-sheet-guest-pronouns-select');
		expect(claim()).toBeEnabled();
		await user.selectOptions(pronounsSelect(), 'they/them');

		expect(identity.pronouns).toBe('they/them');
		await user.click(claim());
		expect(onConfirm).toHaveBeenCalledOnce();
	});

	it('takes a custom text with a space, and an empty one does not block', async () => {
		const user = userEvent.setup();
		const { identity, onConfirm } = renderEmailOnly();

		await user.selectOptions(pronounsSelect(), m['profilePage.pronounsCustomOption']());
		const input = screen.getByRole('textbox', { name: m['guest_attendance.pronouns_label']() });
		expect(input).toHaveAttribute('maxlength', '100');
		expect(claim()).toBeEnabled();
		await user.type(input, 'they or she');

		expect(input).toHaveValue('they or she');
		expect(identity.pronouns).toBe('they or she');
		await user.click(claim());
		expect(onConfirm).toHaveBeenCalledOnce();
	});

	it('is not shown to a signed-in buyer', () => {
		renderSheet({ isAuthenticated: true, identity: new GuestIdentity() });
		expect(
			screen.queryByRole('combobox', { name: m['guest_attendance.pronouns_label']() })
		).toBeNull();
	});
});

describe('CheckoutSheet: questionnaire link of a refusal', () => {
	it('gives the link to the error alert', () => {
		const cart = makeCart(1);
		render(CheckoutSheet, {
			props: {
				open: true,
				cart,
				eventId: EVENT_ID,
				requireTicketNames: false,
				isAuthenticated: false,
				authToken: null,
				organizationSlug: 'acme',
				isProcessing: false,
				purchaseError: new GuestAccountRequiredError('refused', {
					nextStep: 'complete_questionnaire'
				}),
				questionnaireHref: '/events/o/e/questionnaire/q1',
				onConfirm: vi.fn().mockResolvedValue(undefined),
				registry: new CartSeatHoldRegistry()
			}
		});

		expect(screen.getByRole('link', { name: m['guestQuestionnaire.cardCta']() })).toHaveAttribute(
			'href',
			'/events/o/e/questionnaire/q1'
		);
	});
});
