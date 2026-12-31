import { describe, it, expect } from 'vitest';
import {
	buildCartItems,
	buildCartCheckoutParams,
	buildGuestCartCheckoutParams
} from './cart-payload';
import { fingerprintOf, purchaseKeyOf } from './purchase-key';
import type { TierSchemaWithId } from '$lib/types/tickets';
import type { CheckoutGroupSchema, BuyerBillingInfoSchema } from '$lib/api/generated/types.gen';

function makeTier(overrides: Partial<TierSchemaWithId> = {}): TierSchemaWithId {
	return {
		id: overrides.id ?? crypto.randomUUID(),
		name: 'GA',
		payment_method: 'online',
		price_type: 'fixed',
		seat_assignment_mode: 'none',
		currency: 'EUR',
		price: '25.00',
		total_available: 100,
		...overrides
	} as TierSchemaWithId;
}

describe('buildCartItems', () => {
	it('emits one group per tier with N empty tickets when names are off', () => {
		const tier = makeTier();
		const items = buildCartItems(
			[
				{
					tier,
					quantity: 2,
					guestNames: [],
					pwycAmount: null,
					priceCategoryId: null,
					accessibleRequired: false,
					seatIds: []
				}
			],
			{ requireTicketNames: false, defaultName: 'Alice' }
		);
		expect(items).toEqual([{ tier_id: tier.id, tickets: [{}, {}] }]);
	});
	it('emits pwyc_amount only for pwyc tiers, zone/accessible only when set', () => {
		const pwyc = makeTier({ price_type: 'pwyc' });
		const items = buildCartItems(
			[
				{
					tier: pwyc,
					quantity: 1,
					guestNames: [],
					pwycAmount: '15.00',
					priceCategoryId: null,
					accessibleRequired: true,
					seatIds: []
				}
			],
			{ requireTicketNames: false, defaultName: '' }
		);
		expect(items[0].pwyc_amount).toBe(15);
		expect(items[0].accessible_required).toBe(true);
		expect(items[0]).not.toHaveProperty('price_category_id');
	});
	it('carries names and positional seat ids when present', () => {
		const tier = makeTier({ seat_assignment_mode: 'user_choice' });
		const items = buildCartItems(
			[
				{
					tier,
					quantity: 2,
					guestNames: ['Alice', ''],
					pwycAmount: null,
					priceCategoryId: null,
					accessibleRequired: false,
					seatIds: ['s1', 's2']
				}
			],
			{ requireTicketNames: true, defaultName: 'Buyer' }
		);
		expect(items[0].tickets).toEqual([
			{ guest_name: 'Alice', seat_id: 's1' },
			{ guest_name: '', seat_id: 's2' }
		]);
	});
	it('namesShown is true when requireTicketNames is true, regardless of quantity', () => {
		const tier = makeTier();
		// Test with quantity = 1 (the key case: should now have namesShown: true)
		const items = buildCartItems(
			[
				{
					tier,
					quantity: 1,
					guestNames: [''],
					pwycAmount: null,
					priceCategoryId: null,
					accessibleRequired: false,
					seatIds: []
				}
			],
			{ requireTicketNames: true, defaultName: 'DefaultName' }
		);
		// The ticket should have guest_name: '' (not substituted with defaultName)
		expect(items[0].tickets[0]).toEqual({ guest_name: '' });
	});
});

describe('buildCartCheckoutParams', () => {
	function makeCheckoutGroup(): CheckoutGroupSchema {
		return {
			tier_id: crypto.randomUUID(),
			tickets: [{ guest_name: 'Alice' }]
		};
	}

	it('normalizes empty and whitespace discountCode to undefined', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const billingInfo: BuyerBillingInfoSchema = { country: 'US' };

		const result1 = buildCartCheckoutParams(items, '', billingInfo);
		expect(result1.discountCode).toBeUndefined();

		const result2 = buildCartCheckoutParams(items, '  ', billingInfo);
		expect(result2.discountCode).toBeUndefined();

		const result3 = buildCartCheckoutParams(items, ' CODE ', billingInfo);
		expect(result3.discountCode).toBe('CODE');
	});

	it('normalizes null billingInfo to undefined', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];

		const result = buildCartCheckoutParams(items, 'CODE', null);
		expect(result.billingInfo).toBeUndefined();
	});

	it('constructs with key order: items, discountCode, billingInfo', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const billingInfo: BuyerBillingInfoSchema = { country: 'US' };

		const result = buildCartCheckoutParams(items, 'CODE', billingInfo);
		const keys = Object.keys(result);
		expect(keys).toEqual(['items', 'discountCode', 'billingInfo']);
	});

	it('produces byte-identical fingerprint with undefined vs empty params', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];

		// Call with empty code and null billing
		const result1 = buildCartCheckoutParams(items, '', null);
		// Call with only items (equivalent)
		const result2 = buildCartCheckoutParams(items, '', null);

		// Both must have identical byte representation for fingerprinting
		const json1 = JSON.stringify(result1);
		const json2 = JSON.stringify(result2);
		expect(json1).toBe(json2);

		// And should match a minimal object with just items
		const minimal = { items };
		const minimalJson = JSON.stringify(minimal);
		expect(json1).toBe(minimalJson);
	});
});

describe('buildGuestCartCheckoutParams', () => {
	function makeCheckoutGroup(): CheckoutGroupSchema {
		return {
			tier_id: crypto.randomUUID(),
			tickets: [{ guest_name: 'Bob' }]
		};
	}

	it('constructs with strict key order: items, email, first_name, last_name, discountCode, billingInfo', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const identity = { email: ' guest@example.com ', firstName: 'John', lastName: 'Doe' };
		const billingInfo: BuyerBillingInfoSchema = { country: 'US' };

		const result = buildGuestCartCheckoutParams(items, identity, 'CODE', billingInfo);
		const keys = Object.keys(result);
		expect(keys).toEqual([
			'items',
			'email',
			'first_name',
			'last_name',
			'discountCode',
			'billingInfo'
		]);
	});

	it('includes email in fingerprint: different emails produce different JSON', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const identity1 = { email: 'alice@example.com' };
		const identity2 = { email: 'bob@example.com' };

		const result1 = buildGuestCartCheckoutParams(items, identity1, '', null);
		const result2 = buildGuestCartCheckoutParams(items, identity2, '', null);

		const json1 = JSON.stringify(result1);
		const json2 = JSON.stringify(result2);
		expect(json1).not.toBe(json2);
	});

	it('produces identical fingerprint for two identical calls', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const identity = { email: 'guest@example.com' };

		const result1 = buildGuestCartCheckoutParams(items, identity, '', null);
		const result2 = buildGuestCartCheckoutParams(items, identity, '', null);

		const json1 = JSON.stringify(result1);
		const json2 = JSON.stringify(result2);
		expect(json1).toBe(json2);
	});

	it('omits first_name when blank or whitespace; preserves trimmed value otherwise', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];

		// Empty string: omit
		const result1 = buildGuestCartCheckoutParams(
			items,
			{ email: 'guest@example.com', firstName: '' },
			'',
			null
		);
		expect(result1).not.toHaveProperty('first_name');

		// Whitespace: omit
		const result2 = buildGuestCartCheckoutParams(
			items,
			{ email: 'guest@example.com', firstName: '  ' },
			'',
			null
		);
		expect(result2).not.toHaveProperty('first_name');

		// Trimmed value: preserve
		const result3 = buildGuestCartCheckoutParams(
			items,
			{ email: 'guest@example.com', firstName: ' John ' },
			'',
			null
		);
		expect(result3.first_name).toBe('John');
	});

	it('omits last_name when blank or whitespace; preserves trimmed value otherwise', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];

		// Empty string: omit
		const result1 = buildGuestCartCheckoutParams(
			items,
			{ email: 'guest@example.com', lastName: '' },
			'',
			null
		);
		expect(result1).not.toHaveProperty('last_name');

		// Whitespace: omit
		const result2 = buildGuestCartCheckoutParams(
			items,
			{ email: 'guest@example.com', lastName: '  ' },
			'',
			null
		);
		expect(result2).not.toHaveProperty('last_name');

		// Trimmed value: preserve
		const result3 = buildGuestCartCheckoutParams(
			items,
			{ email: 'guest@example.com', lastName: ' Doe ' },
			'',
			null
		);
		expect(result3.last_name).toBe('Doe');
	});

	it('omits discountCode when empty or whitespace', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const identity = { email: 'guest@example.com' };

		const result1 = buildGuestCartCheckoutParams(items, identity, '', null);
		expect(result1).not.toHaveProperty('discountCode');

		const result2 = buildGuestCartCheckoutParams(items, identity, '  ', null);
		expect(result2).not.toHaveProperty('discountCode');

		const result3 = buildGuestCartCheckoutParams(items, identity, ' CODE ', null);
		expect(result3.discountCode).toBe('CODE');
	});

	it('omits billingInfo when null; includes when provided', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const identity = { email: 'guest@example.com' };

		const result1 = buildGuestCartCheckoutParams(items, identity, '', null);
		expect(result1).not.toHaveProperty('billingInfo');

		const billingInfo: BuyerBillingInfoSchema = { country: 'US' };
		const result2 = buildGuestCartCheckoutParams(items, identity, '', billingInfo);
		expect(result2.billingInfo).toEqual(billingInfo);
	});

	it('produces byte-identical fingerprint for minimal params (empty discount, null billing)', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const identity = { email: 'guest@example.com' };

		const result1 = buildGuestCartCheckoutParams(items, identity, '', null);
		const result2 = buildGuestCartCheckoutParams(items, identity, '', null);

		const json1 = JSON.stringify(result1);
		const json2 = JSON.stringify(result2);
		expect(json1).toBe(json2);

		// Should match minimal object: { items, email }
		const minimal = { items, email: 'guest@example.com' };
		const minimalJson = JSON.stringify(minimal);
		expect(json1).toBe(minimalJson);
	});

	it('trims email (always required)', () => {
		const items: CheckoutGroupSchema[] = [makeCheckoutGroup()];
		const identity = { email: '  guest@example.com  ' };

		const result = buildGuestCartCheckoutParams(items, identity, '', null);
		expect(result.email).toBe('guest@example.com');
	});
});

describe('buildCartItems group tickets', () => {
	const mk = (tier: TierSchemaWithId, quantity: number, guestNames: string[] = []) => ({
		tier,
		quantity,
		guestNames,
		pwycAmount: null,
		priceCategoryId: null,
		accessibleRequired: false,
		seatIds: []
	});

	it('N=1 payload is byte-identical to the legacy shape', () => {
		const tier = makeTier();
		const withNames = buildCartItems([mk(tier, 2, ['A', ' B '])], {
			requireTicketNames: true,
			defaultName: 'Buyer'
		});
		expect(JSON.stringify(withNames)).toBe(
			JSON.stringify([{ tier_id: tier.id, tickets: [{ guest_name: 'A' }, { guest_name: 'B' }] }])
		);
		// require_guest_names has no effect at N=1
		const flagged = makeTier({ id: tier.id, require_guest_names: true, people_per_ticket: 1 });
		expect(
			JSON.stringify(
				buildCartItems([mk(flagged, 2, ['A', ' B '])], {
					requireTicketNames: true,
					defaultName: 'Buyer'
				})
			)
		).toBe(JSON.stringify(withNames));
		const noNames = buildCartItems([mk(tier, 2)], { requireTicketNames: false, defaultName: 'x' });
		expect(JSON.stringify(noNames)).toBe(JSON.stringify([{ tier_id: tier.id, tickets: [{}, {}] }]));
	});
	it('N=2 emits quantity x N items; no names at all when both flags are off', () => {
		const tier = makeTier({ people_per_ticket: 2 });
		const [item] = buildCartItems([mk(tier, 2)], { requireTicketNames: false, defaultName: 'B' });
		expect(item.tickets).toEqual([{}, {}, {}, {}]);
	});
	it('leads follow requireTicketNames; companions follow require_guest_names', () => {
		const tier = makeTier({ people_per_ticket: 2, require_guest_names: false });
		const names = ['L1', 'C1', 'L2', 'C2'];
		const [a] = buildCartItems([mk(tier, 2, names)], {
			requireTicketNames: true,
			defaultName: 'B'
		});
		expect(a.tickets).toEqual([{ guest_name: 'L1' }, {}, { guest_name: 'L2' }, {}]);
		const both = makeTier({ people_per_ticket: 2, require_guest_names: true });
		const [b] = buildCartItems([mk(both, 2, names)], {
			requireTicketNames: true,
			defaultName: 'B'
		});
		expect(b.tickets).toEqual([
			{ guest_name: 'L1' },
			{ guest_name: 'C1' },
			{ guest_name: 'L2' },
			{ guest_name: 'C2' }
		]);
		const [c] = buildCartItems([mk(both, 1, [' ', ' C '])], {
			requireTicketNames: false,
			defaultName: 'B'
		});
		expect(c.tickets).toEqual([{}, { guest_name: 'C' }]);
	});
	it('a companion never gets the buyer default name (lead rule unchanged: blank stays blank, names shown)', () => {
		const tier = makeTier({ people_per_ticket: 3, require_guest_names: false });
		const [item] = buildCartItems([mk(tier, 1)], {
			requireTicketNames: true,
			defaultName: 'Buyer'
		});
		expect(item.tickets).toEqual([{ guest_name: '' }, {}, {}]);
		const req = makeTier({ people_per_ticket: 2, require_guest_names: true });
		const [r] = buildCartItems([mk(req, 1)], { requireTicketNames: true, defaultName: 'Buyer' });
		expect(r.tickets).toEqual([{ guest_name: '' }, { guest_name: '' }]);
	});
});

describe('note and pronouns in the checkout params', () => {
	const items: CheckoutGroupSchema[] = [{ tier_id: 't', tickets: [{}] }];
	const billing: BuyerBillingInfoSchema = { country: 'IT' };
	const boxes = [{ id: 'e1', accepted: true }];
	const identity = { email: 'g@example.com', firstName: 'Ada', lastName: 'L' };
	const user = (note?: string) => buildCartCheckoutParams(items, 'CODE', billing, boxes, note);
	const guest = (note?: string, pronouns?: string) =>
		buildGuestCartCheckoutParams(
			items,
			{ ...identity, pronouns },
			'CODE',
			billing,
			'tok',
			boxes,
			note
		);

	it('adds the trimmed values', () => {
		expect(user('  no nuts  ').note).toBe('no nuts');
		expect(guest('  no nuts  ').note).toBe('no nuts');
		expect(guest('', '  they or she  ').pronouns).toBe('they or she');
	});

	it.each(['', '   ', undefined])('leaves the params as before for %j', (empty) => {
		expect(JSON.stringify(user(empty))).toBe(
			JSON.stringify({
				items,
				discountCode: 'CODE',
				billingInfo: billing,
				checkboxes: boxes
			})
		);
		expect(JSON.stringify(guest(empty, empty))).toBe(
			JSON.stringify({
				items,
				email: 'g@example.com',
				first_name: 'Ada',
				last_name: 'L',
				discountCode: 'CODE',
				billingInfo: billing,
				checkboxes: boxes,
				turnstileToken: 'tok'
			})
		);
	});

	it('makes them part of the resume fingerprint and of the purchase key', () => {
		for (const key of [fingerprintOf, purchaseKeyOf]) {
			expect(key(user('a'))).toBe(key(user(' a ')));
			expect(key(user('a'))).not.toBe(key(user('b')));
			expect(key(user('a'))).not.toBe(key(user()));
			expect(key(guest('a'))).not.toBe(key(guest('b')));
			expect(key(guest('a', 'elle'))).not.toBe(key(guest('a', 'il')));
			expect(key(guest('a', 'elle'))).not.toBe(key(guest('a')));
		}
	});
});
