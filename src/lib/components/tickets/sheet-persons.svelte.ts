/**
 * The state of the other people in the checkout sheet that is not in the cart
 * (#1611): the errors at the fields and the locked values of a held reservation.
 * The purchase flow owns it and the sheet shows it. In memory only.
 */
import type { PersonErrors } from '$lib/day-member/person';
import type { EventCart, CartGroup } from './cart.svelte';
import {
	apiCartPersonErrors,
	applyLockedPersons,
	checkCartPersons,
	hasCartPersonErrors,
	type CartPersonErrors,
	type LockedPersons
} from './cart-persons';

export class SheetPersons {
	#getLocked: () => LockedPersons | undefined;
	#getBuyerEmail: () => string | null;
	#byTier = $state<CartPersonErrors['byTier']>({});
	/** Tier where the API said that the buyer already holds an own ticket. */
	ownTicketHeld = $state<string | null>(null);
	/** Grows each time something is marked: the sheet then moves the focus. */
	focusRequest = $state(0);

	constructor(
		getLocked: () => LockedPersons | undefined = () => undefined,
		getBuyerEmail: () => string | null = () => null
	) {
		this.#getLocked = getLocked;
		this.#getBuyerEmail = getBuyerEmail;
	}

	get locked(): LockedPersons | undefined {
		return this.#getLocked();
	}

	get hasMarks(): boolean {
		return (
			this.ownTicketHeld !== null ||
			Object.values(this.#byTier).some((positions) => Object.keys(positions).length > 0)
		);
	}

	/** The cart groups as they are shown and sent. */
	groupsOf(cart: EventCart): CartGroup[] {
		return applyLockedPersons(cart.groups, this.locked);
	}

	errorsAt(tierId: string, position: number): PersonErrors {
		return this.#byTier[tierId]?.[position] ?? {};
	}

	/** Checks every person. True when something is marked. */
	check(cart: EventCart): boolean {
		const errors = checkCartPersons(this.groupsOf(cart), this.#getBuyerEmail());
		this.#show(errors);
		return hasCartPersonErrors(errors);
	}

	/** Marks an API refusal; `null` for an unknown code. */
	refuse(
		cart: EventCart,
		refusal: Parameters<typeof apiCartPersonErrors>[0]
	): CartPersonErrors | null {
		const errors = apiCartPersonErrors(refusal, this.groupsOf(cart));
		if (!errors) return null;
		if (errors.ownTicketHeld) cart.setOwnTicket(errors.ownTicketHeld, false);
		this.#show(errors);
		return errors;
	}

	/** A field was edited: drop its error, and the one about the whole person. */
	unmark(tierId: string, position: number, fields: (keyof PersonErrors)[]): void {
		const current = this.#byTier[tierId]?.[position];
		if (!current) return;
		const cleared: string[] = [...fields, 'form'];
		const next = Object.fromEntries(
			Object.entries(current).filter(([field]) => !cleared.includes(field))
		) as PersonErrors;
		const positions = Object.fromEntries(
			Object.entries(this.#byTier[tierId])
				.map(([key, errors]) => [key, Number(key) === position ? next : errors] as const)
				.filter(([, errors]) => Object.keys(errors).length > 0)
		);
		this.#byTier = { ...this.#byTier, [tierId]: positions };
	}

	/** The sheet closed: the next open starts clean. */
	reset(): void {
		this.#byTier = {};
		this.ownTicketHeld = null;
		this.focusRequest = 0;
	}

	#show(errors: CartPersonErrors): void {
		this.#byTier = errors.byTier;
		this.ownTicketHeld = errors.ownTicketHeld;
		if (this.hasMarks) this.focusRequest += 1;
	}
}
