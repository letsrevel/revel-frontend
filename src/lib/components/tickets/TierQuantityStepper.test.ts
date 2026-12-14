import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import TierQuantityStepper from './TierQuantityStepper.svelte';
import * as m from '$lib/paraglide/messages.js';

const base = { tierName: 'Duo', quantity: 2, max: 5, onSetQuantity: vi.fn() };

describe('TierQuantityStepper', () => {
	it('shows the group unit next to the number for a group tier', () => {
		render(TierQuantityStepper, {
			props: { ...base, unitLabel: m['groupTickets.buy.stepperUnit']({ count: 2 }) }
		});
		expect(screen.getByText(m['groupTickets.buy.stepperUnit']({ count: 2 }))).toBeInTheDocument();
	});

	it('shows no unit for a single-ticket tier', () => {
		render(TierQuantityStepper, { props: base });
		expect(screen.queryByText(m['groupTickets.buy.stepperUnit']({ count: 2 }))).toBeNull();
	});
});
