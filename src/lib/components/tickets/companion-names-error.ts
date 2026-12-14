/**
 * Picks the wording of the 'names' sheet error: a missing name in a group tier
 * that asks for every companion's name says so; everything else keeps the
 * single-ticket wording.
 */
import { peoplePerTicket, type CartGroup } from './cart.svelte';
import { sheetValidationError } from './checkout-sheet-validation';

export function companionNamesFailing(groups: CartGroup[], requireTicketNames: boolean): boolean {
	const failing = groups.find(
		(group) => sheetValidationError([group], requireTicketNames) === 'names'
	);
	return !!failing && peoplePerTicket(failing.tier) > 1 && !!failing.tier.require_guest_names;
}
