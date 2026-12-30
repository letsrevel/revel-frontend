import { describe, it, expect } from 'vitest';
import type { TicketTierDetailSchema } from '$lib/api/generated/types.gen';
import { buildTierPayload, type TierPayloadInput } from './tier-form-payload';
import { checkboxRowsFrom, newCheckboxRow } from './checkbox-draft';

function input(overrides: Partial<TierPayloadInput> = {}): TierPayloadInput {
	return {
		tier: null,
		name: '  General  ',
		description: '',
		paymentMethod: 'free',
		priceType: 'fixed',
		price: '',
		pwycMin: '',
		pwycMax: '',
		currency: 'EUR',
		manualPaymentInstructions: '',
		totalQuantity: '',
		salesStartAt: '',
		salesEndAt: '',
		salesPaused: false,
		eventStart: '',
		checkInPicks: { opensAt: '', closesAt: '' },
		visibility: 'public',
		purchasableBy: 'public',
		restrictedToMembershipTiersIds: [],
		excludedMembershipTiersIds: [],
		restrictVisibilityToLinkedInvitations: true,
		restrictPurchaseToLinkedInvitations: true,
		vatRateOverride: '',
		zeroRuleInputs: {
			paymentMethod: 'free',
			priceType: 'fixed',
			price: '0',
			pwycMin: '',
			pwycMax: '',
			vatRateOverride: '',
			vatExemptionReason: ''
		},
		seatAssignmentMode: 'none',
		maxTicketsPerUser: '',
		grantsMembershipTierId: '',
		venueId: null,
		sectorId: null,
		allowUserCancellation: false,
		cancellationDeadlineMinutes: null,
		refundPolicy: null,
		categoryPricesPayload: undefined,
		peoplePerTicket: 1,
		requireGuestNames: false,
		...overrides
	};
}

describe('buildTierPayload', () => {
	it('builds a free create payload and drops invitation flags that do not apply', () => {
		const p = buildTierPayload(input({ totalQuantity: '50', description: ' hi ' }));
		expect(p).toMatchObject({
			name: 'General',
			description: 'hi',
			payment_method: 'free',
			total_quantity: 50,
			vat_rate: null,
			seat_assignment_mode: 'none',
			max_tickets_per_user: null,
			restrict_visibility_to_linked_invitations: false,
			restrict_purchase_to_linked_invitations: false,
			allow_user_cancellation: false,
			cancellation_deadline_minutes: null,
			refund_policy: null
		});
		expect(p).not.toHaveProperty('category_prices');
		expect(p).not.toHaveProperty('pwyc_min');
		expect(p).not.toHaveProperty('grants_membership_tier_id');
	});

	it('adds pwyc fields and category prices only when present', () => {
		const p = buildTierPayload(
			input({
				paymentMethod: 'online',
				priceType: 'pwyc',
				pwycMin: '5,5',
				pwycMax: '20',
				price: '10',
				vatRateOverride: '19,5',
				categoryPricesPayload: { c1: '12.00' }
			})
		);
		expect(p.pwyc_min).toBe('5.5');
		expect(p.pwyc_max).toBe('20');
		expect(p.vat_rate).toBe(19.5);
		expect(p.category_prices).toEqual({ c1: '12.00' });
	});

	it('keeps refund policy only for paid tiers with cancellation on', () => {
		const refundPolicy = { tiers: [{ minutes_before_event: 90, refund_percentage: '50' }] };
		const p = buildTierPayload(
			input({
				paymentMethod: 'online',
				allowUserCancellation: true,
				cancellationDeadlineMinutes: 90,
				refundPolicy
			})
		);
		expect(p.cancellation_deadline_minutes).toBe(90);
		expect(p).not.toHaveProperty('cancellation_deadline_hours');
		expect(p.refund_policy).toEqual(refundPolicy);
	});

	it('sends an unedited server policy with minutes only, keeping the flat fee', () => {
		const p = buildTierPayload(
			input({
				paymentMethod: 'online',
				allowUserCancellation: true,
				refundPolicy: {
					tiers: [
						{ minutes_before_event: 90, hours_before_event: 1, refund_percentage: '100' },
						{ hours_before_event: 0, refund_percentage: '50' }
					],
					flat_fee: '2.00'
				}
			})
		);
		expect(p.refund_policy).toEqual({
			tiers: [
				{ minutes_before_event: 90, refund_percentage: '100' },
				{ minutes_before_event: 0, refund_percentage: '50' }
			],
			flat_fee: '2.00'
		});
	});

	it('sends the group fields on create', () => {
		const p = buildTierPayload(input({ peoplePerTicket: 4, requireGuestNames: true }));
		expect(p.people_per_ticket).toBe(4);
		expect(p.require_guest_names).toBe(true);
	});

	it('sends the group fields on update and forces names off for N = 1', () => {
		const tier = { id: 't1' } as TicketTierDetailSchema;
		const p = buildTierPayload(input({ tier, peoplePerTicket: 1, requireGuestNames: true }));
		expect(p.people_per_ticket).toBe(1);
		expect(p.require_guest_names).toBe(false);
		expect(p.grants_membership_tier_id).toBeNull();
	});
});

describe('buildTierPayload checkboxes (#1610)', () => {
	const stored = [{ id: 'a', text: ' House rules\n', required: true }];
	const tier = { id: 't1', checkboxes: stored } as TicketTierDetailSchema;

	it('omits an unchanged list, which keeps the stored one', () => {
		const p = buildTierPayload(input({ tier, checkboxes: checkboxRowsFrom(stored) }));
		expect(p).not.toHaveProperty('checkboxes');
	});

	it('sends a changed list, with each kept text byte for byte', () => {
		const rows = [...checkboxRowsFrom(stored), newCheckboxRow('Photos', false)];
		const p = buildTierPayload(input({ tier, checkboxes: rows }));
		expect(p.checkboxes).toEqual([
			{ text: ' House rules\n', required: true },
			{ text: 'Photos', required: false }
		]);
	});

	it('sends [] when every box was removed', () => {
		expect(buildTierPayload(input({ tier, checkboxes: [] })).checkboxes).toEqual([]);
	});

	it('sends a new tier its boxes only when it has some', () => {
		expect(buildTierPayload(input({ checkboxes: [] }))).not.toHaveProperty('checkboxes');
		expect(buildTierPayload(input({ checkboxes: [newCheckboxRow('a')] })).checkboxes).toEqual([
			{ text: 'a', required: true }
		]);
	});
});
