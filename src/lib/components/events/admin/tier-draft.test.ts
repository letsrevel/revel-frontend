import type { TicketTierDetailSchema } from '$lib/api/generated/types.gen';
import { describe, it, expect, beforeEach } from 'vitest';
import {
	stashTierDraft,
	takeTierDraft,
	stripeGateFor,
	tierSeed,
	type TierDraft
} from './tier-draft';

const draft: TierDraft = {
	tierId: null,
	name: 'Early bird',
	description: '',
	paymentMethod: 'online',
	priceType: 'fixed',
	price: '12.50',
	pwycMin: '1',
	pwycMax: '',
	currency: 'EUR',
	vatRateOverride: '',
	manualPaymentInstructions: '',
	totalQuantity: '40',
	salesStartAt: '',
	salesEndAt: '',
	maxTicketsPerUser: '',
	visibility: 'public',
	purchasableBy: 'public'
};

describe('tier draft stash', () => {
	beforeEach(() => sessionStorage.clear());

	it('writes under revel:tier-draft:<eventId> and round-trips once', () => {
		stashTierDraft('e1', draft);
		expect(JSON.parse(sessionStorage.getItem('revel:tier-draft:e1') ?? '')).toEqual(draft);
		expect(takeTierDraft('e1')).toEqual(draft);
		expect(sessionStorage.getItem('revel:tier-draft:e1')).toBeNull();
		expect(takeTierDraft('e1')).toBeNull();
	});

	it('is scoped per event', () => {
		stashTierDraft('e1', draft);
		expect(takeTierDraft('e2')).toBeNull();
		expect(sessionStorage.getItem('revel:tier-draft:e1')).not.toBeNull();
	});

	it('ignores corrupted JSON and wrong shapes (and clears them)', () => {
		sessionStorage.setItem('revel:tier-draft:e1', '{not json');
		expect(takeTierDraft('e1')).toBeNull();
		expect(sessionStorage.getItem('revel:tier-draft:e1')).toBeNull();
		sessionStorage.setItem('revel:tier-draft:e1', '"str"');
		expect(takeTierDraft('e1')).toBeNull();
		sessionStorage.setItem('revel:tier-draft:e1', '{"x":1}');
		expect(takeTierDraft('e1')).toBeNull();
	});
});

describe('takeTierDraft purchasableBy validation', () => {
	beforeEach(() => sessionStorage.clear());

	it('keeps every valid value', () => {
		for (const v of [
			'public',
			'members',
			'invited',
			'invited_and_members',
			'non_members'
		] as const) {
			stashTierDraft('e1', { ...draft, purchasableBy: v });
			expect(takeTierDraft('e1')?.purchasableBy).toBe(v);
		}
	});

	it('falls back to public for an unknown value', () => {
		sessionStorage.setItem(
			'revel:tier-draft:e1',
			JSON.stringify({ ...draft, purchasableBy: 'everyone' })
		);
		expect(takeTierDraft('e1')?.purchasableBy).toBe('public');
	});
});

describe('stripeGateFor', () => {
	it('classifies each state', () => {
		expect(stripeGateFor('online', false, false, false)).toBe('connect');
		expect(stripeGateFor('online', false, true, true)).toBe('billing');
		expect(stripeGateFor('online', false, true, false)).toBeNull();
		expect(stripeGateFor('free', false, false, false)).toBeNull();
		expect(stripeGateFor('online', true, false, false)).toBeNull();
	});
});

describe('group fields survive the Stripe round-trip', () => {
	beforeEach(() => sessionStorage.clear());

	it('stashes and restores peoplePerTicket and requireGuestNames through tierSeed', () => {
		stashTierDraft('e1', { ...draft, peoplePerTicket: 4, requireGuestNames: true });
		const restored = takeTierDraft('e1');
		const seed = tierSeed(null, restored);
		expect(seed.peoplePerTicket).toBe(4);
		expect(seed.requireGuestNames).toBe(true);
	});

	it('falls back to the tier, then to 1 / false', () => {
		const tier = { id: 't', people_per_ticket: 3, require_guest_names: true } as never;
		expect(tierSeed(tier, null).peoplePerTicket).toBe(3);
		expect(tierSeed(tier, null).requireGuestNames).toBe(true);
		expect(tierSeed(null, null).peoplePerTicket).toBe(1);
		expect(tierSeed(null, null).requireGuestNames).toBe(false);
	});
});

describe('tier draft checkboxes (#1610)', () => {
	beforeEach(() => sessionStorage.clear());
	const stored = [{ id: 'a', text: 'Stored', required: true }];
	const tier = { id: 't1', checkboxes: stored } as TicketTierDetailSchema;

	it('restores the stashed boxes, also an emptied list and a blank row', () => {
		for (const checkboxes of [[], [{ text: '', required: false }]]) {
			stashTierDraft('e1', { ...draft, checkboxes });
			expect(tierSeed(tier, takeTierDraft('e1')).checkboxes).toEqual(checkboxes);
		}
	});

	it('loads an old stash without boxes and falls back to the stored ones', () => {
		stashTierDraft('e1', draft);
		const restored = takeTierDraft('e1');
		expect(restored).toEqual(draft);
		expect(tierSeed(tier, restored).checkboxes).toBe(stored);
	});

	it.each([
		['not a list', 'x'],
		['a null box', [null]],
		['a number as text', [{ text: 1, required: true }]],
		['no "required"', [{ text: 'a' }]],
		['four boxes', Array(4).fill({ text: 'a', required: true })]
	])('ignores a malformed value: %s', (_name, checkboxes) => {
		sessionStorage.setItem('revel:tier-draft:e1', JSON.stringify({ ...draft, checkboxes }));
		expect(takeTierDraft('e1')).toEqual(draft);
	});
});
