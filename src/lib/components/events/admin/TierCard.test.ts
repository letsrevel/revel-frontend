import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import TierCard from './TierCard.svelte';
import type { TicketTierDetailSchema } from '$lib/api/generated/types.gen';

function makeTier(totalQuantity: number | null): TicketTierDetailSchema {
	return {
		id: 'tier-1',
		event_id: 'evt-1',
		name: 'Early Bird',
		payment_method: 'offline',
		price_type: 'fixed',
		price: '10.00',
		currency: 'EUR',
		total_quantity: totalQuantity,
		quantity_sold: 0,
		seat_assignment_mode: 'none',
		visibility: 'public',
		purchasable_by: 'public'
	} as TicketTierDetailSchema;
}

function renderCard(
	totalQuantity: number | null,
	eventCapacity: number | null
): ReturnType<typeof render> {
	return render(TierCard, {
		props: { tier: makeTier(totalQuantity), onEdit: vi.fn(), eventCapacity }
	});
}

function overCapacityBadges(): HTMLElement[] {
	return screen
		.queryAllByTestId('status-badge')
		.filter((el) => el.textContent?.includes('Over event capacity'));
}

describe('TierCard event-capacity flag', () => {
	it('shows the badge and explanatory line when quantity exceeds capacity', () => {
		renderCard(40, 30);

		expect(overCapacityBadges()).toHaveLength(1);
		expect(screen.getByTestId('tier-over-capacity')).toHaveTextContent(
			'Event capped at 30: at most 30 can sell'
		);
	});

	it.each([
		['within capacity', 20, 30],
		['equal to capacity', 30, 30],
		['unlimited tier', null, 30],
		['uncapped event', 40, null]
	])('shows nothing when %s', (_label, quantity, capacity) => {
		renderCard(quantity, capacity);

		expect(overCapacityBadges()).toHaveLength(0);
		expect(screen.queryByTestId('tier-over-capacity')).not.toBeInTheDocument();
	});
});

// The admin listing clamps `total_available` by the event's remaining capacity
// and flags it with `capped_by_event` (backend #1209).
describe('TierCard quantity line under an event cap', () => {
	function renderListed(overrides: Partial<TicketTierDetailSchema>): ReturnType<typeof render> {
		return render(TierCard, {
			props: { tier: { ...makeTier(40), ...overrides }, onEdit: vi.fn() }
		});
	}

	it('labels a clamped figure as the event cap', () => {
		renderListed({ total_available: 30, capped_by_event: true });
		expect(screen.getByText('30 of 40 remaining (event cap)')).toBeInTheDocument();
	});

	it('shows the event-capped figure for an unlimited tier', () => {
		renderListed({ total_quantity: null, total_available: 27, capped_by_event: true });
		expect(screen.getByText('27 remaining (event cap)')).toBeInTheDocument();
	});

	it('treats an omitted total_quantity as unlimited', () => {
		renderListed({ total_quantity: undefined, total_available: 27, capped_by_event: true });
		expect(screen.getByText('27 remaining (event cap)')).toBeInTheDocument();
	});

	it('keeps the plain figures when the event cap does not bind', () => {
		renderListed({ total_available: 12, capped_by_event: false });
		expect(screen.getByText('12 of 40 remaining')).toBeInTheDocument();
		expect(screen.queryByText(/event cap\)/)).not.toBeInTheDocument();
	});
});

describe('TierCard purchasable-by label', () => {
	function renderWith(extra: Partial<TicketTierDetailSchema>): void {
		render(TierCard, {
			props: {
				tier: { ...makeTier(10), ...extra } as TicketTierDetailSchema,
				onEdit: vi.fn(),
				eventCapacity: null
			}
		});
	}

	it('says "Non-members only" for a plain non_members tier', () => {
		renderWith({ purchasable_by: 'non_members' });
		expect(screen.getByText('Non-members only')).toBeInTheDocument();
	});

	it('names the excluded membership tiers instead', () => {
		renderWith({
			purchasable_by: 'non_members',
			excluded_membership_tiers: [
				{ id: 'g', name: 'Gold' },
				{ id: 's', name: 'Silver' }
			] as TicketTierDetailSchema['excluded_membership_tiers']
		});
		expect(screen.getByText('Not for members of: Gold, Silver')).toBeInTheDocument();
		expect(screen.queryByText('Non-members only')).not.toBeInTheDocument();
	});
});

describe('TierCard setting warnings (#1314)', () => {
	function renderWith(
		tier: Partial<TicketTierDetailSchema>,
		organizationStripeConnected?: boolean
	): void {
		render(TierCard, {
			props: {
				tier: { ...makeTier(null), ...tier } as TicketTierDetailSchema,
				onEdit: vi.fn(),
				...(organizationStripeConnected === undefined ? {} : { organizationStripeConnected })
			}
		});
	}

	it('D1 shows for an online tier when Stripe is not connected', () => {
		renderWith({ payment_method: 'online' }, false);
		expect(screen.getByTestId('tier-card-warnings')).toHaveTextContent(/online/i);
		expect(screen.getByRole('button', { name: /^Edit tier/ })).toBeInTheDocument();
	});

	it('D1 is hidden when Stripe is connected or the state is unknown', () => {
		renderWith({ payment_method: 'online' }, true);
		expect(screen.queryByRole('list', { name: /./ })).toBeNull();
		expect(screen.queryByRole('button', { name: /^Edit tier/ })).toBeNull();
	});

	it('D1 is hidden by default (unknown Stripe state)', () => {
		renderWith({ payment_method: 'online' });
		expect(screen.queryByRole('button', { name: /^Edit tier/ })).toBeNull();
	});

	it('D2 shows for a free tier with a price above zero', () => {
		renderWith({ payment_method: 'free', price: '5.00' });
		expect(screen.getByRole('button', { name: /^Edit tier/ })).toBeInTheDocument();
	});

	it('D2 is hidden for a free tier with price zero', () => {
		renderWith({ payment_method: 'free', price: '0.00' });
		expect(screen.queryByRole('button', { name: /^Edit tier/ })).toBeNull();
	});
});

describe('TierCard visibility fallback', () => {
	it('title-cases an unmapped visibility value', () => {
		render(TierCard, {
			props: {
				tier: { ...makeTier(null), visibility: 'org-only' } as unknown as TicketTierDetailSchema,
				onEdit: vi.fn()
			}
		});
		expect(screen.getByText('Org Only')).toBeInTheDocument();
	});
});

describe('TierCard group tier (#1770)', () => {
	function renderGroup(overrides: Record<string, unknown>): ReturnType<typeof render> {
		return render(TierCard, {
			props: {
				tier: { ...makeTier(20), total_available: 12, ...overrides } as TicketTierDetailSchema,
				onEdit: vi.fn(),
				eventCapacity: null
			}
		});
	}

	it('shows the group size marker, places remaining and groups left', () => {
		renderGroup({ people_per_ticket: 4, groups_available: 3 });

		expect(screen.getByText('Groups of 4')).toBeInTheDocument();
		expect(screen.getByText(/12 of 20 places left/)).toBeInTheDocument();
		expect(screen.getByText(/3 groups? left/i)).toBeInTheDocument();
	});

	it('omits the groups-left line when groups_available is not a number', () => {
		renderGroup({ people_per_ticket: 4, groups_available: null });

		expect(screen.getByText('Groups of 4')).toBeInTheDocument();
		expect(screen.queryByText(/groups? left/i)).not.toBeInTheDocument();
	});

	it('leaves a single-person tier unchanged', () => {
		renderGroup({ people_per_ticket: 1, groups_available: 12 });

		expect(screen.queryByText(/Groups of/)).not.toBeInTheDocument();
		expect(screen.queryByText(/places left/)).not.toBeInTheDocument();
		expect(screen.getByText(/12 of 20/)).toBeInTheDocument();
	});
});
