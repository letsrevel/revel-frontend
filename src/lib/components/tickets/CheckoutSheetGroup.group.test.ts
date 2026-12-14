import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import CheckoutSheetGroup from './CheckoutSheetGroup.svelte';
import { EventCart, type CartGroup } from './cart.svelte';
import { CartSeatHoldRegistry } from './cart-seat-registry.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';
import * as m from '$lib/paraglide/messages.js';

const tier = {
	id: 'tier-g',
	event_id: 'e',
	name: 'Couples',
	price: '40.00',
	currency: 'EUR',
	total_available: null,
	seat_assignment_mode: 'none',
	payment_method: 'online',
	allow_user_cancellation: false,
	people_per_ticket: 2
} as TierSchemaWithId;

function renderGroup(over: Partial<TierSchemaWithId>, requireTicketNames: boolean) {
	const cart = new EventCart({ remainingFor: () => undefined, eventRemaining: () => null });
	const setName = vi.spyOn(cart, 'setGuestName').mockImplementation(() => undefined);
	const group: CartGroup = {
		tier: { ...tier, ...over },
		quantity: 2,
		guestNames: [],
		pwycAmount: null,
		priceCategoryId: null,
		accessibleRequired: false,
		seatIds: []
	};
	render(CheckoutSheetGroup, {
		props: {
			group,
			cart,
			requireTicketNames,
			isProcessing: false,
			isFree: false,
			chart: null,
			discountedPrice: null,
			registry: new CartSeatHoldRegistry(),
			isGuest: false,
			onPwycKeydown: vi.fn()
		}
	});
	return setName;
}

describe('CheckoutSheetGroup group tickets', () => {
	it('shows the group count header', () => {
		renderGroup({}, false);
		expect(
			screen.getByText(
				new RegExp(
					m['groupTickets.buy.groupCount']({ count: 2, people: 4 }).replace(/[()]/g, '\\$&')
				)
			)
		).toBeInTheDocument();
	});

	it('renders lead and companion inputs per group and writes person indexes', async () => {
		const setName = renderGroup({ require_guest_names: true }, true);
		expect(screen.getByText(m['groupTickets.buy.groupHeading']({ index: 2 }))).toBeInTheDocument();
		await userEvent.type(
			screen.getByLabelText(m['groupTickets.buy.companionNameLabel']({ person: 2, index: 2 })),
			'B'
		);
		expect(setName).toHaveBeenCalledWith('tier-g', 3, 'B');
		await userEvent.type(
			screen.getByLabelText(m['groupTickets.buy.leadNameLabel']({ index: 2 })),
			'L'
		);
		expect(setName).toHaveBeenCalledWith('tier-g', 2, 'L');
		expect(screen.getAllByRole('textbox')).toHaveLength(4);
	});

	it('shows only lead inputs when companions are not required', () => {
		renderGroup({ require_guest_names: false }, true);
		expect(screen.getAllByRole('textbox')).toHaveLength(2);
		expect(
			screen.queryByLabelText(m['groupTickets.buy.companionNameLabel']({ person: 2, index: 1 }))
		).not.toBeInTheDocument();
	});

	it('shows companion inputs only when the event does not require lead names', () => {
		renderGroup({ require_guest_names: true }, false);
		expect(screen.getAllByRole('textbox')).toHaveLength(2);
		expect(
			screen.queryByLabelText(m['groupTickets.buy.leadNameLabel']({ index: 1 }))
		).not.toBeInTheDocument();
	});

	it('shows no inputs when nothing requires names', () => {
		renderGroup({ require_guest_names: false }, false);
		expect(screen.queryAllByRole('textbox')).toHaveLength(0);
	});
});

describe('CheckoutSheetGroup PWYC without an amount', () => {
	it('shows a dash, not a zero price, in the group header', () => {
		renderGroup({ price_type: 'pwyc', pwyc_min: '20.00' }, false);
		expect(screen.getByTestId('group-total')).toHaveTextContent('—');
		expect(screen.getByTestId('group-total')).not.toHaveTextContent(/0[.,]00/);
	});

	it('gives screen readers words instead of the dash', () => {
		renderGroup({ price_type: 'pwyc', pwyc_min: '20.00' }, false);
		const total = screen.getByTestId('group-total');
		expect(total.querySelector('[aria-hidden="true"]')).toHaveTextContent('—');
		expect(total.querySelector('.sr-only')).toHaveTextContent('Not calculated yet');
	});
});
