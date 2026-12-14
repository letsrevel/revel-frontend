import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import CartSummaryBar from './CartSummaryBar.svelte';
import * as m from '$lib/paraglide/messages.js';

const base = {
	count: 2,
	totalDisplay: '20.00',
	currency: 'EUR',
	isFree: false,
	isPending: false,
	onBuy: vi.fn()
};

describe('CartSummaryBar', () => {
	it('counts tickets by default', () => {
		render(CartSummaryBar, { props: base });
		expect(
			screen.getByText(m['cart.ticketCount']({ count: 2 }), { exact: false })
		).toBeInTheDocument();
	});

	it('counts people when asked to', () => {
		render(CartSummaryBar, { props: { ...base, countAsPeople: true } });
		expect(
			screen.getByText(m['groupTickets.buy.peopleCount']({ count: 2 }), { exact: false })
		).toBeInTheDocument();
	});
});
