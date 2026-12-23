import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import TierCard from './TierCard.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';
import * as m from '$lib/paraglide/messages.js';

function makeTier(overrides: Partial<TierSchemaWithId> = {}): TierSchemaWithId {
	return {
		id: 'tier-1',
		event_id: 'event-1',
		name: 'Couples',
		description: null,
		price: '40',
		currency: 'EUR',
		payment_method: 'online',
		price_type: 'fixed',
		total_available: 20,
		can_purchase: true,
		...overrides
	} as TierSchemaWithId;
}

function renderCard(tier: TierSchemaWithId, withStepper = false) {
	render(TierCard, {
		props: {
			tier,
			isAuthenticated: true,
			isEligible: true,
			onSelectTier: vi.fn(),
			quickBuy: withStepper
				? { quantity: 0, max: 5, joinBlock: null, onSetQuantity: vi.fn(), disabled: false }
				: undefined
		}
	});
}

describe('TierCard group tickets', () => {
	it('shows per-group price, admits line and groups left for N = 2', () => {
		renderCard(makeTier({ people_per_ticket: 2, groups_available: 3 }));
		expect(screen.getByText(m['groupTickets.buy.perGroup']({ size: 2 }))).toBeInTheDocument();
		expect(screen.getByText(m['groupTickets.buy.admitsPeople']({ size: 2 }))).toBeInTheDocument();
		expect(screen.getByText(m['groupTickets.buy.groupsLeft']({ count: 3 }))).toBeInTheDocument();
	});

	it('is sold out when no whole group is left', () => {
		renderCard(makeTier({ people_per_ticket: 2, groups_available: 0, total_available: 1 }));
		expect(screen.getAllByText(/sold out/i).length).toBeGreaterThan(0);
	});

	it('names the stepper by groups for N = 2', () => {
		renderCard(makeTier({ people_per_ticket: 2, groups_available: 3 }), true);
		expect(
			screen.getByRole('group', {
				name: m['groupTickets.buy.stepperLabel']({ tierName: 'Couples' })
			})
		).toBeInTheDocument();
	});

	it('renders a normal tier exactly as before for N = 1', () => {
		renderCard(makeTier({ people_per_ticket: 1 }), true);
		expect(screen.queryByText(/per group of/i)).not.toBeInTheDocument();
		expect(screen.queryByText(/admits/i)).not.toBeInTheDocument();
		expect(screen.getByText(/20 remaining/i)).toBeInTheDocument();
		expect(
			screen.getByRole('group', { name: m['cart.quantityFor']({ tierName: 'Couples' }) })
		).toBeInTheDocument();
	});
});
