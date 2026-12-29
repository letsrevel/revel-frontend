/**
 * The state of the checkboxes in the checkout sheet that is not in the cart:
 * the marks on missing ticks, the notice after a reload and the locked answers
 * of a held reservation. The purchase flow owns it and the sheet shows it.
 */
import { missingRequired, type CheckboxTicks } from '$lib/utils/checkbox-answers';
import type { BuyerBillingInfoSchema, CheckboxSchema } from '$lib/api/generated/types.gen';
import type { SentAnswers } from '$lib/utils/checkout-session';
import type { EventCart } from './cart.svelte';

/** What the sheet sends besides the cart and the buyer's identity. */
export interface SheetInputs {
	/** The applied code; '' = none. */
	discountCode: string;
	billingInfo: BuyerBillingInfoSchema | null;
}

const NO_INPUTS: SheetInputs = { discountCode: '', billingInfo: null };

export class SheetCheckboxes {
	#getLocked: () => SentAnswers | null;
	#event = $state<string[]>([]);
	#tiers = $state<Record<string, string[]>>({});
	/** Shown above the buttons after the boxes were loaded again. */
	notice = $state<string | null>(null);
	/** Grows each time boxes are marked: the sheet then moves the focus. */
	focusRequest = $state(0);
	/** Reported by the open sheet: a part of "the same purchase" for the lock. */
	inputs = $state.raw<SheetInputs>(NO_INPUTS);

	constructor(getLocked: () => SentAnswers | null = () => null) {
		this.#getLocked = getLocked;
	}

	get locked(): SentAnswers | null {
		return this.#getLocked();
	}

	get eventErrors(): string[] {
		return this.#event;
	}

	tierErrors(tierId: string): string[] {
		return this.#tiers[tierId] ?? [];
	}

	get hasMarks(): boolean {
		return this.#event.length > 0 || Object.values(this.#tiers).some((ids) => ids.length > 0);
	}

	/**
	 * Marks the required boxes without a tick, limited to `only` when given. A
	 * locked box cannot change, so it is never missing. True when a box is marked.
	 */
	markMissing(cart: EventCart, only?: string[]): boolean {
		const locked = this.locked;
		const missing = (
			boxes: CheckboxSchema[] | undefined,
			ticks: CheckboxTicks,
			sent: CheckboxTicks = {}
		): string[] =>
			missingRequired(boxes, ticks).filter(
				(id) => !Object.hasOwn(sent, id) && (only?.includes(id) ?? true)
			);
		this.#event = missing(cart.eventCheckboxes, cart.eventTicks, locked?.event);
		this.#tiers = Object.fromEntries(
			cart.groups.map((group) => [
				group.tier.id,
				missing(group.tier.checkboxes, group.checkboxTicks ?? {}, locked?.tiers[group.tier.id])
			])
		);
		if (!this.hasMarks) return false;
		this.focusRequest += 1;
		return true;
	}

	unmarkEvent(id: string): void {
		this.#event = this.#event.filter((other) => other !== id);
	}

	unmarkTier(tierId: string, id: string): void {
		this.#tiers = { ...this.#tiers, [tierId]: this.tierErrors(tierId).filter((o) => o !== id) };
	}

	/**
	 * The sheet closed: the next open starts clean. The inputs stay: a cancel in
	 * the ticket window compares the held purchase with them while it is closed.
	 */
	reset(): void {
		this.#event = [];
		this.#tiers = {};
		this.notice = null;
		this.focusRequest = 0;
	}

	/** The cart is empty: its purchase is over. */
	forgetInputs(): void {
		this.inputs = NO_INPUTS;
	}
}
