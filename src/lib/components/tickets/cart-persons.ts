/**
 * The "other people" of the checkout cart (#1611), as pure functions.
 *
 * On a tier that allows day members, ticket 0 may be the buyer's own; each
 * other ticket needs a person. `persons` is indexed by ticket position and is
 * never cut or shifted: a change of the quantity or of `ownTicket` only changes
 * which positions are read. Names and emails stay in memory: never store them.
 */
import {
	apiPersonErrors,
	checkPerson,
	checkPersonList,
	hasPersonErrors,
	normalizePerson,
	type Person,
	type PersonErrorCode,
	type PersonErrors
} from '$lib/day-member/person';

export interface GroupPersons {
	/** Ticket 0 is the buyer's own. */
	ownTicket: boolean;
	persons: Person[];
}

/** What these functions read of a cart group. Groups are given in display order. */
export interface PersonGroup {
	tier: { id: string; day_members_allowed?: boolean | null; people_per_ticket?: number | null };
	quantity: number;
	ownTicket: boolean;
	persons: readonly Person[];
}

export interface PersonPlace {
	tierId: string;
	position: number;
}

export interface CartPersonErrors {
	/** Errors by tier id, then by ticket position. */
	byTier: Record<string, Record<number, PersonErrors>>;
	/** First wrong position in display order, for the focus. */
	first: PersonPlace | null;
	/** A refusal that belongs to no position. */
	general: PersonErrorCode | null;
	/** Tier where the API says that the buyer already holds an own ticket. */
	ownTicketHeld: string | null;
}

/** The persons of a group that was just added. */
export function newGroupPersons(holdsOwnTicket: boolean): GroupPersons {
	return { ownTicket: !holdsOwnTicket, persons: [] };
}

/** The positions that need a person, in ascending order. */
export function personPositions(group: Omit<PersonGroup, 'persons'>): number[] {
	if (!group.tier.day_members_allowed) return [];
	const tickets = group.quantity * Math.max(1, group.tier.people_per_ticket ?? 1);
	const first = group.ownTicket ? 1 : 0;
	return Array.from({ length: Math.max(0, tickets - first) }, (_, i) => first + i);
}

/** The typed person of a position; empty when nothing is typed. */
export function personAt(persons: readonly Person[], position: number): Person {
	return { fullName: persons[position]?.fullName ?? '', email: persons[position]?.email ?? '' };
}

/** A new list with one position written; the positions before it are filled. */
export function withPerson(
	persons: readonly Person[],
	position: number,
	patch: Partial<Person>
): Person[] {
	const next = Array.from({ length: Math.max(persons.length, position + 1) }, (_, i) =>
		personAt(persons, i)
	);
	next[position] = { ...next[position], ...patch };
	return next;
}

function noErrors(): CartPersonErrors {
	return { byTier: {}, first: null, general: null, ownTicketHeld: null };
}

function addError(result: CartPersonErrors, place: PersonPlace, errors: PersonErrors): void {
	result.byTier[place.tierId] ??= {};
	result.byTier[place.tierId][place.position] = errors;
	result.first ??= place;
}

/**
 * Checks every position that needs a person. An email is unique in the whole
 * cart: the later use gets the error.
 */
export function checkCartPersons(
	groups: readonly PersonGroup[],
	buyerEmail: string | null
): CartPersonErrors {
	const result = noErrors();
	const seen = new Set<string>();

	for (const group of groups) {
		for (const position of personPositions(group)) {
			const person = personAt(group.persons, position);
			const errors = checkPerson(person);
			const email = normalizePerson(person).email.toLowerCase();
			if (!errors.email) {
				if (checkPersonList([person], buyerEmail)) errors.email = 'is_buyer';
				else if (seen.has(email)) errors.email = 'duplicate';
			}
			if (email) seen.add(email);
			if (hasPersonErrors(errors)) addError(result, { tierId: group.tier.id, position }, errors);
		}
	}
	return result;
}

export function hasCartPersonErrors(errors: CartPersonErrors): boolean {
	return !!(errors.first || errors.general || errors.ownTicketHeld);
}

/**
 * The payload of one ticket: a position with a person gets `day_member` and
 * loses `guest_name` (the API refuses both together). Other tickets stay as
 * they are.
 */
export function withDayMember<T extends { guest_name?: string | null }>(
	ticket: T,
	group: PersonGroup,
	position: number
): T & { day_member?: { full_name: string; email: string } } {
	if (!personPositions(group).includes(position)) return ticket;
	const { fullName, email } = normalizePerson(personAt(group.persons, position));
	const result = { ...ticket, day_member: { full_name: fullName, email } };
	delete result.guest_name;
	return result;
}

/** An API refusal in the shape of `checkCartPersons`; `null` for an unknown code. */
export function apiCartPersonErrors(
	refusal: { code?: unknown; tier_id?: string | null; index?: number | null },
	groups: readonly PersonGroup[]
): CartPersonErrors | null {
	const errors = apiPersonErrors(refusal.code);
	if (!errors) return null;

	const result = noErrors();
	const group = groups.find((g) => g.tier.id === refusal.tier_id);
	const position = refusal.index;

	if (group && typeof position === 'number') {
		if (personPositions(group).includes(position)) {
			addError(result, { tierId: group.tier.id, position }, errors);
			return result;
		}
		// No person was sent for the own ticket, so no name is missing there.
		if (refusal.code === 'day_member_required' && position === 0 && group.ownTicket) {
			result.ownTicketHeld = group.tier.id;
			return result;
		}
	}
	result.general = errors.form ?? errors.email ?? errors.fullName ?? null;
	return result;
}

/**
 * True when the cart needs the sheet: a tier allows other people. Also for one
 * ticket: only the sheet lets the buyer say that it is not for them.
 */
export function needsSheetForPersons(groups: readonly PersonGroup[]): boolean {
	return groups.some((group) => !!group.tier.day_members_allowed);
}

export type LockedPersons = Record<string, GroupPersons>;

function copyPersons(persons: readonly Person[]): Person[] {
	return Array.from({ length: persons.length }, (_, i) => personAt(persons, i));
}

/**
 * A plain copy of what was sent, to keep while the payment is held. Only tiers
 * that allow other people, and only the positions that went out: a typed person
 * that was not sent stays open.
 */
export function lockPersons(groups: readonly PersonGroup[]): LockedPersons {
	return Object.fromEntries(
		groups
			.filter((group) => group.tier.day_members_allowed)
			.map((group) => {
				const sent = new Set(personPositions(group));
				const persons = copyPersons(group.persons).map((person, position) =>
					sent.has(position) ? person : { fullName: '', email: '' }
				);
				return [group.tier.id, { ownTicket: group.ownTicket, persons }];
			})
	);
}

/** True when the lock holds what was sent for this position. */
export function isLockedPosition(held: GroupPersons | undefined, position: number): boolean {
	const person = held?.persons[position];
	return !!(person?.fullName || person?.email);
}

/**
 * The groups for the payload and the sheet: a locked tier gives its locked
 * values. A position that was not sent keeps what is typed.
 */
export function applyLockedPersons<G extends PersonGroup>(
	groups: readonly G[],
	locked: LockedPersons | null | undefined
): G[] {
	return groups.map((group) => {
		const held = locked?.[group.tier.id];
		if (!held) return group;
		const length = Math.max(group.persons.length, held.persons.length);
		const persons = Array.from({ length }, (_, i) =>
			personAt(isLockedPosition(held, i) ? held.persons : group.persons, i)
		);
		return { ...group, ownTicket: held.ownTicket, persons };
	});
}
