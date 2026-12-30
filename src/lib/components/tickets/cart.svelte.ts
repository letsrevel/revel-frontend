/**
 * Per-event shopping cart for the multi-tier checkout (#853). One CartGroup per
 * tier, mirroring the backend's CheckoutGroupSchema. In-memory only: seat holds
 * are server-backed and everything else is cheap to re-pick.
 *
 * The cart enforces the cart-wide constraints worth preventing pre-submit
 * (one currency, one payment method, a waived ticket alone) and the layered per-user caps:
 * per-tier `remaining` is already min(tier cap, event cap) server-side; the
 * event-level shared budget (BE #901) additionally shrinks as OTHER groups
 * grow. Everything else relies on the API's 400s.
 */
import { untrack } from 'svelte';
import type { TierSchemaWithId } from '$lib/types/tickets';
import type { CheckboxSchema, TierRemainingTicketsSchema } from '$lib/api/generated/types.gen';
import { keepTicksFor, type CheckboxTicks } from '$lib/utils/checkbox-answers';
import type { EventCheckboxes } from '$lib/utils/load-checkboxes';
import type { SentAnswers } from '$lib/utils/checkout-session';
import type { Person } from '$lib/day-member/person';
import {
	applyLockedPersons,
	newGroupPersons,
	personsForSeats,
	type LockedPersons
} from './cart-persons';

export const MAX_TICKETS_PER_GROUP = 50;
export const MAX_CART_GROUPS = 20;
/** The API's limit for the buyer's note on the tickets. */
export const TICKET_NOTE_MAX_LENGTH = 200;

/** People covered by one purchased ticket of this tier (1 = a normal ticket). */
export function peoplePerTicket(tier: TierSchemaWithId): number {
	return Math.max(1, tier.people_per_ticket ?? 1);
}

/** A group tier that asks for the name of every person (companions included). */
export function needsCompanionNames(tier: TierSchemaWithId): boolean {
	return peoplePerTicket(tier) > 1 && (tier.require_guest_names ?? false);
}

/** `quantity` counts picks (GROUPS for a group tier); this is people/places. */
export function placesFor(group: Pick<CartGroup, 'tier' | 'quantity'>): number {
	return group.quantity * peoplePerTicket(group.tier);
}

export interface CartGroup {
	tier: TierSchemaWithId;
	quantity: number;
	guestNames: string[];
	pwycAmount: string | null;
	priceCategoryId: string | null;
	accessibleRequired: boolean;
	seatIds: string[];
	/** Ticks of this tier's checkboxes; absent until the first tick. */
	checkboxTicks?: CheckboxTicks;
	/** Ticket 0 is the buyer's own (#1611; only read on tiers with `day_members_allowed`). */
	ownTicket: boolean;
	/** Other people, by ticket position. In memory only: never store them. */
	persons: Person[];
}

export type JoinBlock = 'currency' | 'payment_method' | 'one_ticket' | null;

export interface EventCartDeps {
	/** Per-tier layered remaining from my-status; undefined = no info. */
	remainingFor: (tierId: string) => TierRemainingTicketsSchema | undefined;
	/** Event-level shared budget (BE #901); null = no cap / not exposed yet. */
	eventRemaining: () => number | null;
	/**
	 * Event's own `max_tickets_per_user` (#853 PR 4) — a guest has no
	 * `remainingFor`/`eventRemaining` info (both come from my-status, which
	 * requires auth), so this is the ONLY per-user cap a guest cart can see.
	 * Optional: absent = no cap from this term (unchanged pre-PR-4 behavior).
	 */
	eventMaxTicketsPerUser?: () => number | null;
	/** The event's own checkboxes (the buyer answers them one time per cart). */
	eventCheckboxes?: () => CheckboxSchema[] | undefined;
	/** The signed-in buyer already has an own ticket of this tier (#1611). */
	holdsOwnTicket?: (tierId: string) => boolean;
	/** The event takes a note from the buyer. */
	acceptsNotes?: () => boolean;
}

/**
 * A tier the buyer can quantity-pick with a stepper (spec §2.1). Names and
 * PWYC amounts are no longer disqualifying here — they're collected in the
 * checkout sheet before submit (see `EventCart.needsSheet`). Best-available
 * seated tiers are steppable too (the sheet collects zone/accessible); only
 * `user_choice` tiers need the seat picker instead of a stepper.
 */
export function quickBuyEligible(tier: TierSchemaWithId): boolean {
	return tier.seat_assignment_mode !== 'user_choice' && tier.payment_method !== 'hidden';
}

export class EventCart {
	#deps: EventCartDeps;
	groups = $state<CartGroup[]>([]);
	/** Ticks of the event's checkboxes. In memory only, like the whole cart. */
	eventTicks = $state<CheckboxTicks>({});
	/** The buyer's note for the organizers, as typed; send `noteToSend`. */
	note = $state('');
	#epoch = 0;

	constructor(deps: EventCartDeps) {
		this.#deps = deps;
	}

	readonly isEmpty = $derived(this.groups.length === 0);
	/** Total PLACES (people) in the cart: the unit the event budgets count in. */
	readonly totalPlaces = $derived(this.groups.reduce((sum, g) => sum + placesFor(g), 0));
	/** True when any group in the cart is a group tier (N > 1): counts then read as people. */
	readonly hasGroupTier = $derived(this.groups.some((g) => peoplePerTicket(g.tier) > 1));
	readonly currency = $derived(this.groups[0]?.tier.currency ?? null);
	readonly paymentMethod = $derived(this.groups[0]?.tier.payment_method ?? null);
	/** Groups whose tier requires the buyer to pick specific seats. */
	readonly userChoiceGroups = $derived(
		this.groups.filter((g) => g.tier.seat_assignment_mode === 'user_choice')
	);
	/** Groups whose tier auto-assigns seats server-side (still needs zone/accessible in the sheet). */
	readonly bestAvailableGroups = $derived(
		this.groups.filter((g) => g.tier.seat_assignment_mode === 'best_available')
	);

	get eventCheckboxes(): CheckboxSchema[] {
		return this.#deps.eventCheckboxes?.() ?? [];
	}

	get acceptsNotes(): boolean {
		return this.#deps.acceptsNotes?.() ?? false;
	}

	/** Trimmed; '' when the event does not accept notes. */
	get noteToSend(): string {
		return this.acceptsNotes ? this.note.trim() : '';
	}

	/** True when the buyer has a box to read: of the event or of a tier in the cart. */
	get hasCheckboxes(): boolean {
		return this.eventCheckboxes.length > 0 || this.groups.some((g) => !!g.tier.checkboxes?.length);
	}

	/** Changes each time the cart becomes empty: a late async result must not apply. */
	get epoch(): number {
		return this.#epoch;
	}

	/** Every route that removes a group: an empty cart keeps no tick and no note. */
	#setGroups(groups: CartGroup[]): void {
		if (groups.length === 0) {
			this.#epoch += 1;
			this.eventTicks = {};
			this.note = '';
		}
		this.groups = groups;
	}

	toggleEventCheckbox(id: string, accepted: boolean): void {
		if (this.isEmpty) return;
		this.eventTicks = { ...this.eventTicks, [id]: accepted };
	}

	toggleTierCheckbox(tierId: string, id: string, accepted: boolean): void {
		const group = this.groupFor(tierId);
		if (!group) return;
		group.checkboxTicks = { ...group.checkboxTicks, [id]: accepted };
	}

	/**
	 * Boxes loaded again. Takes only the checkboxes of a tier, never a price. The
	 * event's boxes come from `eventCheckboxes`, so the owner of the event updates
	 * them. `untick: false` keeps the ticks of the texts that are still there; it
	 * never adds one.
	 */
	applyCheckboxes(loaded: EventCheckboxes, { untick }: { untick: boolean }): void {
		this.eventTicks = untick ? {} : keepTicksFor(loaded.event, this.eventTicks);
		for (const group of this.groups) {
			const boxes = loaded.tiers[group.tier.id];
			if (boxes) group.tier = { ...group.tier, checkboxes: boxes };
			const allowed = loaded.dayMembersAllowed?.[group.tier.id];
			if (allowed !== undefined) group.tier = { ...group.tier, day_members_allowed: allowed };
			group.checkboxTicks = untick
				? {}
				: keepTicksFor(group.tier.checkboxes, group.checkboxTicks ?? {});
		}
	}

	/** Removes the ticks of the boxes that these sent answers hold. */
	untickCheckboxes(sent: SentAnswers): void {
		const without = (ticks: CheckboxTicks, ids: CheckboxTicks): CheckboxTicks =>
			Object.fromEntries(Object.entries(ticks).filter(([id]) => !Object.hasOwn(ids, id)));
		this.eventTicks = without(this.eventTicks, sent.event);
		for (const group of this.groups) {
			const ids = sent.tiers[group.tier.id];
			if (ids && group.checkboxTicks) group.checkboxTicks = without(group.checkboxTicks, ids);
		}
	}

	holdsOwnTicket(tierId: string): boolean {
		return this.#deps.holdsOwnTicket?.(tierId) ?? false;
	}

	setOwnTicket(tierId: string, ownTicket: boolean): void {
		const group = this.groupFor(tierId);
		if (group) group.ownTicket = ownTicket;
	}

	setPerson(tierId: string, position: number, person: Person): void {
		const group = this.groupFor(tierId);
		if (!group) return;
		while (group.persons.length <= position) group.persons.push({ fullName: '', email: '' });
		group.persons[position] = person;
	}

	/** A held reservation is gone: what it sent stays typed, also in a cart built again. */
	restorePersons(sent: LockedPersons | undefined): void {
		if (!sent) return;
		for (const group of this.groups) {
			const restored = applyLockedPersons([group], sent)[0];
			group.ownTicket = restored.ownTicket;
			group.persons = restored.persons;
		}
	}

	groupFor(tierId: string): CartGroup | undefined {
		return this.groups.find((g) => g.tier.id === tierId);
	}

	quantityFor(tierId: string): number {
		return this.groupFor(tierId)?.quantity ?? 0;
	}

	joinBlock(tier: TierSchemaWithId): JoinBlock {
		if (this.isEmpty || this.groupFor(tier.id)) return null;
		// A waived ticket (#1597) must be the only ticket in the whole cart.
		if (tier.capacity_waived || this.groups.some((g) => g.tier.capacity_waived)) {
			return 'one_ticket';
		}
		if (tier.payment_method !== this.paymentMethod) return 'payment_method';
		if (tier.currency !== this.currency) return 'currency';
		return null;
	}

	/** Max picks for `tier`. Group tiers count groups; every cap is computed in places first. */
	maxQuantity(tier: TierSchemaWithId): number {
		if (!this.groupFor(tier.id) && this.groups.length >= MAX_CART_GROUPS) return 0;
		const people = peoplePerTicket(tier);
		let cap = MAX_TICKETS_PER_GROUP;
		if (tier.total_available != null) cap = Math.min(cap, tier.total_available);
		// Per-tier term: my-status info when present (remaining: null = unlimited,
		// already in places); first-time buyers get the eligibility shape with NO
		// remaining_tickets at all (BE #902 note on #853), so fall back to the
		// tier's own cap (counts GROUPS, so x people). Guard on tier_id matching
		// the tier we asked about — a lookup that doesn't filter by id must never
		// leak another tier's remaining onto this one.
		const info = this.#deps.remainingFor(tier.id);
		const matchedInfo = info && info.tier_id === tier.id ? info : undefined;
		const tierTerm = matchedInfo
			? matchedInfo.remaining
			: tier.max_tickets_per_user != null
				? tier.max_tickets_per_user * people
				: null;
		if (tierTerm != null) cap = Math.min(cap, tierTerm);
		// Event budgets are shared across the whole cart (places): other groups'
		// places consume them (#863 review).
		const otherPlaces = this.totalPlaces - this.placesOf(tier.id);
		// Per-person event budget: the fallback for when my-status carries no
		// event_remaining (the guest path).
		const eventMaxTickets = this.#deps.eventMaxTicketsPerUser?.();
		if (eventMaxTickets != null) cap = Math.min(cap, eventMaxTickets - otherPlaces);
		const eventRemaining = this.#deps.eventRemaining();
		if (eventRemaining != null) cap = Math.min(cap, eventRemaining - otherPlaces);
		return Math.max(0, Math.floor(cap / people));
	}

	/** Places held by the group of `tierId` (0 when absent). */
	placesOf(tierId: string): number {
		const group = this.groupFor(tierId);
		return group ? placesFor(group) : 0;
	}

	/**
	 * `user_choice` tiers are quantity-driven by the seat picker, not the stepper —
	 * guard on the tier's (or an already-present group's) seat mode and no-op.
	 */
	setQuantity(tier: TierSchemaWithId, quantity: number): void {
		if (tier.seat_assignment_mode === 'user_choice') return;
		const existing = this.groupFor(tier.id);
		if (existing?.tier.seat_assignment_mode === 'user_choice') return;
		const clamped = Math.max(0, Math.min(quantity, this.maxQuantity(tier)));
		if (clamped === 0) {
			if (existing) this.#setGroups(this.groups.filter((g) => g.tier.id !== tier.id));
			return;
		}
		if (existing) {
			existing.quantity = clamped;
			return;
		}
		if (this.joinBlock(tier)) return;
		this.groups = [
			...this.groups,
			{
				tier,
				quantity: clamped,
				guestNames: [],
				pwycAmount: null,
				priceCategoryId: null,
				accessibleRequired: false,
				seatIds: [],
				...newGroupPersons(this.holdsOwnTicket(tier.id))
			}
		];
	}

	/**
	 * Writes the picked seat ids for a `user_choice` tier, creating the group if
	 * absent (respecting `joinBlock`, same as `setQuantity`) and deriving
	 * `quantity` from `seatIds.length`; an empty array removes the group.
	 * Deliberately uncapped here — the seat picker's own controller enforces the
	 * max (via its `getMaxQuantity` callback) as seats are picked, so the store
	 * doesn't duplicate that logic or truncate a list handed to it.
	 */
	setSeatIds(tier: TierSchemaWithId, seatIds: string[]): void {
		const existing = this.groupFor(tier.id);
		if (seatIds.length === 0) {
			if (existing) this.#setGroups(this.groups.filter((g) => g.tier.id !== tier.id));
			return;
		}
		if (existing) {
			// Untracked: an effect calls this, and must not run again for what it writes here.
			untrack(() => {
				if (existing.persons.length > 0) existing.persons = personsForSeats(existing, seatIds);
			});
			existing.seatIds = seatIds;
			existing.quantity = seatIds.length;
			return;
		}
		if (this.joinBlock(tier)) return;
		this.groups = [
			...this.groups,
			{
				tier,
				quantity: seatIds.length,
				guestNames: [],
				pwycAmount: null,
				priceCategoryId: null,
				accessibleRequired: false,
				seatIds,
				...newGroupPersons(this.holdsOwnTicket(tier.id))
			}
		];
	}

	setZone(tierId: string, priceCategoryId: string | null): void {
		const group = this.groupFor(tierId);
		if (!group) return;
		group.priceCategoryId = priceCategoryId;
	}

	setAccessible(tierId: string, value: boolean): void {
		const group = this.groupFor(tierId);
		if (!group) return;
		group.accessibleRequired = value;
	}

	clear(): void {
		this.#setGroups([]);
	}

	/** Drops every group matching `predicate`; returns the removed groups. */
	removeWhere(predicate: (group: CartGroup) => boolean): CartGroup[] {
		const removed = this.groups.filter(predicate);
		if (removed.length > 0) this.#setGroups(this.groups.filter((g) => !predicate(g)));
		return removed;
	}

	/**
	 * True when checkout needs the sheet: the event accepts a note (a direct
	 * "Buy" has no place for it), the event or a tier has a checkbox,
	 * any group needs names or a PWYC
	 * amount, or auto-assigns seats server-side (best_available groups collect
	 * zone/accessible in the sheet). `isGuest` (#853 PR 4) unconditionally
	 * forces the sheet too — a guest needs it for contact/billing details the
	 * direct-buy path never collects; an empty cart never reaches Buy, so the
	 * unguarded OR is harmless.
	 */
	needsSheet(requireTicketNames: boolean, isGuest = false): boolean {
		return (
			isGuest ||
			this.acceptsNotes ||
			this.hasCheckboxes ||
			this.groups.some(
				(g) =>
					requireTicketNames ||
					needsCompanionNames(g.tier) ||
					g.tier.price_type === 'pwyc' ||
					g.tier.seat_assignment_mode === 'best_available'
			)
		);
	}

	/** Writes a guest name at PERSON `index`, padding `guestNames` to the group's places first. */
	setGuestName(tierId: string, index: number, value: string): void {
		const group = this.groupFor(tierId);
		if (!group) return;
		while (group.guestNames.length < placesFor(group)) group.guestNames.push('');
		group.guestNames[index] = value;
	}

	setPwycAmount(tierId: string, value: string | null): void {
		const group = this.groupFor(tierId);
		if (!group) return;
		group.pwycAmount = value;
	}
}
