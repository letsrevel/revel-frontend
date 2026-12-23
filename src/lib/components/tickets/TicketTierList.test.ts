import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import TicketTierList from './TicketTierList.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';
import * as m from '$lib/paraglide/messages.js';

function makeTier(overrides: Partial<TierSchemaWithId> = {}): TierSchemaWithId {
	return {
		id: 'tier-1',
		event_id: 'event-1',
		name: 'General Admission',
		description: null,
		price: '0',
		currency: 'EUR',
		payment_method: 'free',
		price_type: 'fixed',
		total_available: null,
		can_purchase: true,
		...overrides
	} as TierSchemaWithId;
}

function renderList(props: Record<string, unknown> = {}) {
	return render(TicketTierList, {
		props: {
			tiers: [makeTier()],
			isAuthenticated: true,
			membershipTier: null,
			viewerRunsEvent: false,
			onSelectTier: vi.fn(),
			...props
		}
	});
}

// The list renders in two places since the tiers dialog (#853 follow-up): the
// page body and the dialog. `headingId` keeps the heading anchor unique per
// mount — without it both would emit id="ticket-tiers".
describe('TicketTierList — heading anchor', () => {
	it('defaults its heading anchor to ticket-tiers', () => {
		const { container } = renderList();
		expect(container.querySelector('#ticket-tiers')).toBeInTheDocument();
		expect(container.querySelector('section')?.getAttribute('aria-labelledby')).toBe(
			'ticket-tiers'
		);
	});

	it('headingId overrides both the heading id and the section label wiring', () => {
		const { container } = renderList({ headingId: 'ticket-tiers-dialog' });
		expect(container.querySelector('#ticket-tiers-dialog')).toBeInTheDocument();
		expect(container.querySelector('#ticket-tiers')).not.toBeInTheDocument();
		expect(container.querySelector('section')?.getAttribute('aria-labelledby')).toBe(
			'ticket-tiers-dialog'
		);
	});
});

// #1770: a group tier sells whole groups, so 0 groups left is sold out even
// with a single place left over. The page sticker repeats TierCard's own
// "Sold out" badge, so a sold-out page shows the words twice.
describe('TicketTierList — sold-out sticker for group tiers', () => {
	const soldOut = () => screen.queryAllByText(m['tierCard.soldOut']());

	it('shows the sticker when a group tier has 0 groups left', () => {
		renderList({
			tiers: [makeTier({ people_per_ticket: 2, groups_available: 0, total_available: 1 })]
		});
		expect(soldOut()).toHaveLength(2);
	});

	it('shows no sticker while a group is still available', () => {
		renderList({
			tiers: [makeTier({ people_per_ticket: 2, groups_available: 1, total_available: 3 })]
		});
		expect(soldOut()).toHaveLength(0);
	});
});
