import { describe, it, expect } from 'vitest';
import {
	canUnconfirmPayment,
	getGuestNameIfDifferent,
	getTicketPaymentLabel,
	getTicketPronouns,
	isPwycTicket,
	saleSourceLabel
} from './ticket-helpers';

interface TicketFixture {
	guest_name: unknown;
	user: Record<string, unknown>;
}

function ticket(guestName: unknown, user: Record<string, unknown> = {}): TicketFixture {
	return {
		guest_name: guestName,
		user: { first_name: 'Ann', last_name: 'Attendee', ...user }
	};
}

describe('getGuestNameIfDifferent with a masked holder', () => {
	it('is null when the guest name is the display_name staff supplied', () => {
		const masked = { known: false, display_name: 'Guest Gina', email: 'gina@example.com' };
		expect(getGuestNameIfDifferent({ guest_name: 'Guest Gina', user: masked })).toBeNull();
	});
});

describe('getGuestNameIfDifferent', () => {
	it('returns the holder name when it differs from the purchaser', () => {
		expect(getGuestNameIfDifferent(ticket('Bob Bearer'))).toBe('Bob Bearer');
	});

	it('hides the holder name when it matches the purchaser (case/space-insensitive)', () => {
		expect(getGuestNameIfDifferent(ticket('  ann ATTENDEE '))).toBeNull();
	});

	it('returns null for a nameless ticket', () => {
		expect(getGuestNameIfDifferent(ticket(null))).toBeNull();
		expect(getGuestNameIfDifferent(ticket(undefined))).toBeNull();
		expect(getGuestNameIfDifferent(ticket(''))).toBeNull();
	});

	it('treats a whitespace-only name as nameless', () => {
		expect(getGuestNameIfDifferent(ticket('   '))).toBeNull();
	});

	it('treats non-string holder names as nameless', () => {
		expect(getGuestNameIfDifferent(ticket(42))).toBeNull();
		expect(getGuestNameIfDifferent(ticket({ name: 'Bob' }))).toBeNull();
	});

	it('returns the trimmed holder name', () => {
		expect(getGuestNameIfDifferent(ticket('  Bob Bearer  '))).toBe('Bob Bearer');
	});
});

describe('getTicketPaymentLabel (#959)', () => {
	const doorTier = { payment_method: 'at_the_door' };

	it('labels a box-office comp as Comp, not the tier method', () => {
		expect(getTicketPaymentLabel({ sale_source: 'box_office_comp', tier: doorTier })).toBe('Comp');
	});

	it('labels a box-office sale as Door sale', () => {
		expect(getTicketPaymentLabel({ sale_source: 'box_office_sale', tier: doorTier })).toBe(
			'Door sale'
		);
	});

	it('keeps the tier method for checkout, series-pass and unrecorded tickets', () => {
		expect(getTicketPaymentLabel({ sale_source: 'checkout', tier: doorTier })).toBe('At the Door');
		expect(getTicketPaymentLabel({ sale_source: 'series_pass', tier: doorTier })).toBe(
			'At the Door'
		);
		expect(getTicketPaymentLabel({ sale_source: null, tier: doorTier })).toBe('At the Door');
	});
});

describe('invitation comps (#1530)', () => {
	it('labels an invitation comp like a box-office comp', () => {
		expect(saleSourceLabel('invitation_comp')).toBe('Comp');
		expect(saleSourceLabel('invitation_comp')).toBe(saleSourceLabel('box_office_comp'));
	});

	const offline = { status: 'active', tier: { payment_method: 'offline' } };

	it('can unconfirm an active offline ticket that is not a comp', () => {
		expect(canUnconfirmPayment({ ...offline, sale_source: 'checkout' })).toBe(true);
		expect(canUnconfirmPayment({ ...offline, sale_source: null })).toBe(true);
	});

	it.each(['invitation_comp', 'box_office_comp'])('cannot unconfirm a %s', (source) => {
		expect(canUnconfirmPayment({ ...offline, sale_source: source })).toBe(false);
	});

	it('never treats a comp as a pay-what-you-can ticket needing a price', () => {
		const pwyc = { tier: { payment_method: 'offline', price_type: 'pwyc' } };
		expect(isPwycTicket({ ...pwyc, sale_source: 'checkout' })).toBe(true);
		expect(isPwycTicket({ ...pwyc, sale_source: 'invitation_comp' })).toBe(false);
	});
});

describe('getTicketPronouns', () => {
	type Input = Parameters<typeof getTicketPronouns>[0];

	function row(overrides: Record<string, unknown> = {}): Input {
		return {
			guest_name: '',
			user: { first_name: 'Ann', last_name: 'Attendee', pronouns: 'she/her' },
			...overrides
		} as unknown as Input;
	}

	it('prefers the typed pronouns, then the profile ones', () => {
		expect(getTicketPronouns(row({ guest_pronouns: ' they/them ' }))).toBe('they/them');
		for (const guest_pronouns of [undefined, null, '', '  ']) {
			expect(getTicketPronouns(row({ guest_pronouns }))).toBe('she/her');
		}
	});

	it('is null when neither has a value', () => {
		expect(getTicketPronouns(row({ user: { pronouns: '' } }))).toBeNull();
		expect(getTicketPronouns(row({ user: {} }))).toBeNull();
	});

	it('uses only the typed pronouns for another typed name', () => {
		expect(getTicketPronouns(row({ guest_name: 'Bob', guest_pronouns: 'he/him' }))).toBe('he/him');
		expect(getTicketPronouns(row({ guest_name: 'Bob' }))).toBeNull();
	});

	it('is null for a day member', () => {
		expect(
			getTicketPronouns(row({ guest_pronouns: 'they/them', day_member: { first_name: 'Dana' } }))
		).toBeNull();
	});
});
