/**
 * The refusals that the checkout sheet shows itself (#1610, #1611): at a
 * checkbox or at a person. Part of the purchase flow (`cart-purchase-flow`).
 */
import * as m from '$lib/paraglide/messages.js';
import { checkboxRefusalAction, CheckboxRefusedError } from '$lib/utils/checkbox-answers';
import type { EventCheckboxes } from '$lib/utils/load-checkboxes';
import type { EventCart } from '../tickets/cart.svelte';
import type { SheetCheckboxes } from '../tickets/sheet-checkboxes.svelte';
import type { SheetPersons } from '../tickets/sheet-persons.svelte';
import { DayMemberRefusedError, needsTierReload } from './day-member-refusal';
import type { createTierReload } from './tier-reload.svelte';

export interface CheckoutRefusalDeps {
	cart: EventCart;
	checkboxes: SheetCheckboxes;
	persons: SheetPersons;
	tierReload: ReturnType<typeof createTierReload>;
	openSheet: () => void;
	/** The inline error of the sheet. */
	setError: (error: unknown) => void;
	onCheckboxesReloaded: (loaded: EventCheckboxes) => void;
}

/** Returns the handler: `null` for an error that the sheet does not show itself. */
export function createCheckoutRefusals(deps: CheckoutRefusalDeps) {
	const { cart, checkboxes, persons, tierReload, openSheet, setError, onCheckboxesReloaded } = deps;

	/** A sale refused because of a person: show it at the fields (#1611). */
	async function handlePersonRefusal({ refusal, message }: DayMemberRefusedError): Promise<void> {
		openSheet();
		const found = persons.refuse(cart, refusal);
		// What belongs to no field is said above the buttons.
		const general = !found || !!found.general;
		setError(general ? new Error(message) : null);
		if (!needsTierReload(refusal, general)) return;
		const loaded = await tierReload.run();
		if (loaded === 'stale' || loaded === 'failed') return;
		onCheckboxesReloaded(loaded);
		cart.applyCheckboxes(loaded, { untick: false });
		// The fields can be gone now: the sheet still says why.
		setError(new Error(message));
	}

	/** Refusals that the sheet shows itself. `null` for any other error. */
	function handleRefusal(error: unknown): Promise<void> | null {
		if (error instanceof CheckboxRefusedError) return handleCheckboxRefusal(error);
		if (error instanceof DayMemberRefusedError) return handlePersonRefusal(error);
		return null;
	}

	/** A sale refused because of the checkbox answers: act on its `code`. */
	async function handleCheckboxRefusal(error: CheckboxRefusedError): Promise<void> {
		setError(null);
		const shown = [
			...cart.eventCheckboxes,
			...cart.groups.flatMap((group) => group.tier.checkboxes ?? [])
		];
		const action = checkboxRefusalAction(error, shown);
		if (action === 'mark' || action === 'show') {
			openSheet();
			// Nothing to mark would leave the buyer without a word: show the server text.
			if (action === 'show' || !checkboxes.markMissing(cart, error.checkboxIds)) {
				setError(error);
			}
			return;
		}

		const loaded = await tierReload.run();
		if (loaded === 'stale') return;
		if (loaded === 'failed') {
			openSheet();
			checkboxes.notice = m['checkboxes.reloadFailed']();
			return;
		}
		const untick = action === 'reload-untick';
		onCheckboxesReloaded(loaded);
		cart.applyCheckboxes(loaded, { untick });
		openSheet();
		checkboxes.notice = untick ? m['checkboxes.changed']() : m['checkboxes.updated']();
		if (!untick) checkboxes.markMissing(cart, error.checkboxIds);
	}

	return handleRefusal;
}
