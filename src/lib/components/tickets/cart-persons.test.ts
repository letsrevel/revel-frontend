import { describe, expect, it } from 'vitest';
import {
	apiCartPersonErrors,
	applyLockedPersons,
	buyerTicketGroup,
	checkCartPersons,
	hasCartPersonErrors,
	lockPersons,
	needsSheetForPersons,
	newGroupPersons,
	personAt,
	personPositions,
	withDayMember,
	withPerson,
	type PersonGroup
} from './cart-persons';
import { EventCart } from './cart.svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';

const ada = { fullName: 'Ada Lovelace', email: 'ada@example.org' };
const bob = { fullName: 'Bob Stone', email: 'bob@example.org' };

function group(over: Partial<PersonGroup> = {}, id = 't1'): PersonGroup {
	return {
		tier: { id, day_members_allowed: true },
		quantity: 2,
		ownTicket: true,
		persons: [],
		...over
	};
}

describe('state', () => {
	it('has the own ticket on, unless the buyer already holds one', () => {
		expect(newGroupPersons(false)).toEqual({ ownTicket: true, persons: [] });
		expect(newGroupPersons(true)).toEqual({ ownTicket: false, persons: [] });
	});

	it('gives the positions that need a person', () => {
		expect(personPositions(group({ quantity: 1 }))).toEqual([]);
		expect(personPositions(group({ quantity: 1, ownTicket: false }))).toEqual([0]);
		expect(personPositions(group({ quantity: 3 }))).toEqual([1, 2]);
		expect(personPositions(group({ quantity: 0 }))).toEqual([]);
		expect(personPositions(group({ quantity: 0, ownTicket: false }))).toEqual([]);
	});

	it('needs nobody on a tier without day members', () => {
		for (const day_members_allowed of [false, null, undefined]) {
			const tier = { id: 't1', day_members_allowed };
			expect(personPositions(group({ tier, ownTicket: false }))).toEqual([]);
		}
	});

	it('counts people for a group ticket, as the payload does', () => {
		const tier = { id: 't1', day_members_allowed: true, people_per_ticket: 2 };
		expect(personPositions(group({ tier, quantity: 2 }))).toEqual([1, 2, 3]);
	});

	it('writes one position and leaves the input alone', () => {
		const before = [ada];
		const after = withPerson(before, 2, { email: 'c@example.org' });
		expect(after).toEqual([
			ada,
			{ fullName: '', email: '' },
			{ fullName: '', email: 'c@example.org' }
		]);
		expect(before).toEqual([ada]);
		expect(withPerson(after, 0, { fullName: 'Ada K' })[0]).toEqual({ ...ada, fullName: 'Ada K' });
	});

	it('keeps typed persons at their position through toggles and quantities', () => {
		const cart = new EventCart({ remainingFor: () => undefined, eventRemaining: () => null });
		const tier = { id: 't1', day_members_allowed: true } as TierSchemaWithId;
		cart.setQuantity(tier, 3);
		cart.setPerson('t1', 1, ada);
		cart.setPerson('t1', 2, bob);
		cart.setOwnTicket('t1', false);
		cart.setQuantity(tier, 1);
		cart.setQuantity(tier, 3);
		const [group] = cart.groups;
		expect(group.quantity).toBe(3);
		expect(personAt(group.persons, 1)).toEqual(ada);
		expect(personAt(group.persons, 2)).toEqual(bob);
		expect(withDayMember({}, group, 2).day_member?.email).toBe(bob.email);
	});
});

describe('buyerTicketGroup', () => {
	const plain = group({ tier: { id: 'plain' } });
	const others = group({ tier: { id: 'others', day_members_allowed: true }, ownTicket: false });
	const own = group({ tier: { id: 'own', day_members_allowed: true }, ownTicket: true });

	it('takes the first group whose ticket 0 is not for another person', () => {
		expect(buyerTicketGroup([others, own, plain])).toBe(own);
		expect(buyerTicketGroup([plain, own])).toBe(plain);
	});

	it('is empty when each ticket is for another person', () => {
		expect(buyerTicketGroup([others])).toBeUndefined();
		expect(buyerTicketGroup([])).toBeUndefined();
	});
});

describe('checkCartPersons', () => {
	it('passes a complete cart, also without a buyer email', () => {
		const result = checkCartPersons([group({ persons: [bob, ada] })], null);
		expect(hasCartPersonErrors(result)).toBe(false);
		expect(result.byTier).toEqual({});
	});

	it('reports each missing field and focuses the first in display order', () => {
		const result = checkCartPersons(
			[group({ quantity: 1 }, 'own'), group({ quantity: 3 }, 't2')],
			null
		);
		const missing = { fullName: 'name_required', email: 'email_required' };
		expect(result.byTier).toEqual({ t2: { 1: missing, 2: missing } });
		expect(result.first).toEqual({ tierId: 't2', position: 1 });
		expect(hasCartPersonErrors(result)).toBe(true);
	});

	it('checks ticket 0 when the own ticket is off', () => {
		const result = checkCartPersons([group({ quantity: 1, ownTicket: false })], null);
		expect(result.first).toEqual({ tierId: 't1', position: 0 });
	});

	it('refuses the same email in two tiers, whatever the case', () => {
		const other = { fullName: 'Ada Two', email: ' ADA@Example.org ' };
		const result = checkCartPersons(
			[group({ persons: [bob, ada] }, 't1'), group({ persons: [bob, other] }, 't2')],
			null
		);
		expect(result.byTier).toEqual({ t2: { 1: { email: 'duplicate' } } });
	});

	// The same rule as the backend (`normalize_email_for_matching`), and no other.
	it.each([
		['anna+1@x.com', 'anna+2@x.com', true],
		['Anna@x.com', 'anna+2@X.com', true],
		['a.nna@gmail.com', 'anna+x@gmail.com', true],
		['a.nna@googlemail.com', 'anna@googlemail.com', true],
		['a.nna@x.com', 'anna@x.com', false],
		['anna@gmail.com', 'anna@googlemail.com', false]
	])('compares the mailbox of %s and %s', (one, two, same) => {
		const persons = [bob, { ...ada, email: one }, { ...bob, email: two }];
		const result = checkCartPersons([group({ quantity: 3, persons })], null);
		expect(result.byTier).toEqual(same ? { t1: { 2: { email: 'duplicate' } } } : {});
		const buyer = checkCartPersons([group({ persons })], two);
		expect(buyer.byTier).toEqual(same ? { t1: { 1: { email: 'is_buyer' } } } : {});
	});

	it('refuses the buyer email, whatever the case', () => {
		const result = checkCartPersons([group({ persons: [bob, ada] })], 'Ada@EXAMPLE.org ');
		expect(result.byTier).toEqual({ t1: { 1: { email: 'is_buyer' } } });
	});

	it('ignores a hidden person', () => {
		const groups = [
			group({ quantity: 1, persons: [ada] }, 't1'),
			group({ ownTicket: false, quantity: 1, persons: [ada, ada] }, 't2')
		];
		expect(hasCartPersonErrors(checkCartPersons(groups, null))).toBe(false);
	});

	it('shows a format error before a duplicate', () => {
		const bad = { fullName: 'Ada', email: 'ada' };
		const result = checkCartPersons([group({ quantity: 3, persons: [bob, bad, bad] })], null);
		expect(result.byTier.t1[2]).toEqual({ email: 'email_invalid' });
	});
});

describe('withDayMember', () => {
	const ticket = { guest_name: 'Me', seat_id: 's1' };

	it('gives normalized values and drops guest_name', () => {
		const persons = [bob, { fullName: ' D\u2019Arc ', email: ' d@example.org ' }];
		expect(withDayMember(ticket, group({ persons }), 1)).toStrictEqual({
			seat_id: 's1',
			day_member: { full_name: "D'Arc", email: 'd@example.org' }
		});
		expect(ticket.guest_name).toBe('Me');
	});

	it('leaves the own ticket and a tier without day members as they are', () => {
		expect(withDayMember(ticket, group({ persons: [ada, bob] }), 0)).toStrictEqual(ticket);
		const plain = group({ tier: { id: 't1' }, persons: [ada, bob] });
		expect(withDayMember(ticket, plain, 1)).toStrictEqual(ticket);
	});
});

describe('apiCartPersonErrors', () => {
	const groups = [group({ quantity: 1 }, 't1'), group({ quantity: 2 }, 't2')];
	const refuse = (code: unknown, tier_id: string | null, index: number | null) =>
		apiCartPersonErrors({ code, tier_id, index }, groups);

	it('puts the error at the refused position', () => {
		const result = refuse('day_member_duplicate', 't2', 1);
		expect(result?.byTier).toEqual({ t2: { 1: { email: 'duplicate' } } });
		expect(result?.first).toEqual({ tierId: 't2', position: 1 });
		expect(result?.general).toBeNull();
		expect(refuse('day_member_required', 't2', 1)?.byTier.t2[1]).toEqual({
			fullName: 'name_required'
		});
	});

	it('tells a held own ticket apart from a missing name', () => {
		const result = refuse('day_member_required', 't2', 0);
		expect(result).toEqual({ byTier: {}, first: null, general: null, ownTicketHeld: 't2' });
		expect(result && hasCartPersonErrors(result)).toBe(true);
	});

	it('says a general error for a missing own person on a tier without day members', () => {
		const plain = [group({ tier: { id: 'p', day_members_allowed: false } })];
		const result = apiCartPersonErrors(
			{ code: 'day_member_required', tier_id: 'p', index: 0 },
			plain
		);
		expect(result).toEqual({
			byTier: {},
			first: null,
			general: 'name_required',
			ownTicketHeld: null
		});
	});

	it.each([
		['day_member_limit', null, null, 'limit'],
		['day_member_is_buyer', 't2', null, 'is_buyer'],
		['day_member_is_buyer', null, 1, 'is_buyer'],
		['day_member_duplicate', 'gone', 1, 'duplicate'],
		['day_member_duplicate', 't2', 7, 'duplicate'],
		['day_member_duplicate', 't2', 0, 'duplicate'],
		['day_member_not_allowed', 't2', 9, 'not_allowed']
	])('gives a general error for %s at %s/%s', (code, tierId, index, general) => {
		expect(refuse(code, tierId, index)).toEqual({
			byTier: {},
			first: null,
			general,
			ownTicketHeld: null
		});
	});

	it.each([
		['user', 'duplicate_held'],
		['guest', 'duplicate_held_guest'],
		[undefined, 'duplicate']
	] as const)('says where else a server duplicate is (%s)', (holder, code) => {
		const once = [group({ persons: [ada, bob] })];
		const result = apiCartPersonErrors(
			{ code: 'day_member_duplicate', tier_id: 't1', index: 1 },
			once,
			holder
		);
		expect(result?.byTier.t1[1]).toEqual({ email: code });
	});

	it('keeps the old text for an email that the cart uses twice', () => {
		const twice = [group({ persons: [ada, bob] }), group({ persons: [ada, bob] }, 't2')];
		const result = apiCartPersonErrors(
			{ code: 'day_member_duplicate', tier_id: 't2', index: 1 },
			twice,
			'user'
		);
		expect(result?.byTier.t2[1]).toEqual({ email: 'duplicate' });
	});

	it('gives null for an unknown code', () => {
		expect(refuse('sold_out', 't2', 1)).toBeNull();
		expect(refuse(undefined, null, null)).toBeNull();
	});
});

describe('needsSheetForPersons', () => {
	it('is true for each tier that allows other people, also for one ticket', () => {
		expect(needsSheetForPersons([])).toBe(false);
		expect(needsSheetForPersons([group({ quantity: 1 })])).toBe(true);
		expect(needsSheetForPersons([group({ tier: { id: 'x' } })])).toBe(false);
		expect(needsSheetForPersons([group({ tier: { id: 'x' } }), group()])).toBe(true);
	});
});

describe('locked persons', () => {
	it('sends the locked values, not the later typed ones', () => {
		const typed = group({ persons: withPerson([], 1, ada) });
		const locked = lockPersons([typed]);
		typed.persons[1].email = 'changed@example.org';

		const later = [
			{ ...typed, ownTicket: false, note: 'kept' },
			{ ...group({ persons: [bob] }, 't2'), note: 'new' }
		];
		const [held, free] = applyLockedPersons(later, locked);
		expect(held.ownTicket).toBe(true);
		expect(held.note).toBe('kept');
		expect(withDayMember({}, held, 1).day_member?.email).toBe(ada.email);
		expect(free).toBe(later[1]);

		held.persons[1].email = 'x@example.org';
		expect(locked.t1.persons[1].email).toBe(ada.email);
	});

	it('changes nothing without a lock', () => {
		const groups = [group()];
		expect(applyLockedPersons(groups, null)).toEqual(groups);
		expect(applyLockedPersons(groups, undefined)).toEqual(groups);
	});
});
