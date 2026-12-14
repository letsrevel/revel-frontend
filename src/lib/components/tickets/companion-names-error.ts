/**
 * Picks the wording of the 'names' sheet error: a missing name in a group tier
 * that asks for every companion's name says so; a group tier that asks only for
 * the main holder's name says that; everything else keeps the single-ticket wording.
 */
import { needsCompanionNames, peoplePerTicket, type CartGroup } from './cart.svelte';
import { sheetValidationError } from './checkout-sheet-validation';

export type NamesErrorKind = 'companions' | 'leads' | 'single';

export function namesErrorKind(groups: CartGroup[], requireTicketNames: boolean): NamesErrorKind {
	const failing = groups.find(
		(group) => sheetValidationError([group], requireTicketNames) === 'names'
	);
	if (!failing) return 'single';
	if (needsCompanionNames(failing.tier)) return 'companions';
	return peoplePerTicket(failing.tier) > 1 ? 'leads' : 'single';
}
