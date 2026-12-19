import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import * as m from '$lib/paraglide/messages.js';
import type { TicketTierSchema } from '$lib/api/generated/types.gen';
import CancellationPolicySummary from './CancellationPolicySummary.svelte';

const base = {
	id: 't1',
	name: 'Entry',
	payment_method: 'online',
	currency: 'EUR',
	allow_user_cancellation: true
} as unknown as TicketTierSchema;

function tier(extra: Record<string, unknown>): TicketTierSchema {
	return { ...base, ...extra } as TicketTierSchema;
}

function rows(): (string | undefined)[] {
	return screen.getAllByRole('listitem').map((li) => li.textContent?.trim());
}

describe('CancellationPolicySummary', () => {
	it('renders minute brackets to the minute, most generous first', () => {
		render(CancellationPolicySummary, {
			tier: tier({
				refund_policy: {
					tiers: [
						{ minutes_before_event: 90, refund_percentage: '50' },
						{ minutes_before_event: 1440, refund_percentage: '100' }
					],
					flat_fee: '0'
				}
			})
		});
		expect(rows()).toEqual([
			m['cancellationPolicy.bracketRow']({ duration: '1 day', pct: '100' }),
			m['cancellationPolicy.bracketRow']({ duration: '1 hr 30 min', pct: '50' })
		]);
		expect(rows()[1]).toContain('1 hr 30 min');
	});

	it('falls back to hours for legacy tiers', () => {
		render(CancellationPolicySummary, {
			tier: tier({
				cancellation_deadline_hours: 24,
				refund_policy: {
					tiers: [{ hours_before_event: 48, refund_percentage: '100' }],
					flat_fee: '0'
				}
			})
		});
		expect(rows()[0]).toContain('2 days');
		expect(screen.getByText(/1 day/, { selector: 'p' })).toBeInTheDocument();
	});

	it('lets minutes win over hours when both are present', () => {
		render(CancellationPolicySummary, {
			tier: tier({
				cancellation_deadline_minutes: 90,
				cancellation_deadline_hours: 24,
				refund_policy: {
					tiers: [{ minutes_before_event: 30, hours_before_event: 48, refund_percentage: '100' }],
					flat_fee: '0'
				}
			})
		});
		expect(rows()[0]).toContain('30 min');
		expect(rows()[0]).not.toContain('2 days');
		expect(screen.getByText(/1 hr 30 min/, { selector: 'p' })).toBeInTheDocument();
	});

	it('shows the flat deadline line without brackets', () => {
		render(CancellationPolicySummary, { tier: tier({ cancellation_deadline_minutes: 90 }) });
		expect(
			screen.getByText(m['cancellationPolicy.fullRefundUntilDeadline']({ duration: '1 hr 30 min' }))
		).toBeInTheDocument();
	});
});
