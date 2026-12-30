/**
 * Pure builder for the per-ticket purchase items of the logged-in checkout.
 *
 * When the event requires holder names, every item carries a non-empty
 * guest_name (falling back to the buyer's default for the hidden
 * single-ticket input). When it doesn't, guest_name is omitted entirely so
 * the backend records a nameless ticket and the "rename later" path stays
 * unambiguous. No runes — plain function so this stays unit-testable.
 */
import type { TicketPurchaseItem } from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';

/**
 * Holder name for a ticket whose name input was never shown (single-ticket
 * purchase, or a non-dialog claim). The buyer's profile name, falling back to
 * a localized placeholder so guest_name is never empty when the event requires
 * one (backend min_length 1). Shared by the dialog and the checkout controller.
 */
export function defaultGuestName(userName: string): string {
	return userName.trim() || m['ticketConfirmationDialog.defaultGuestName']();
}

export interface PurchaseItemsOptions {
	guestNames: string[];
	requireTicketNames: boolean;
	/** Whether the name inputs were shown (multi-ticket purchase). */
	namesShown: boolean;
	/** Buyer's display-name fallback for a hidden single-ticket input. */
	defaultName: string;
	heldSeatIds: string[];
	/** user_choice seating: attach the held seat ids positionally. */
	useHeldSeats: boolean;
	/**
	 * Group tickets: people per purchased ticket (N). One item per PERSON, in
	 * chunks of N; the first item of each chunk is the group's lead. Default 1.
	 */
	peoplePerTicket?: number;
	/** Group tickets: companions (non-lead people) must carry a name. */
	requireGuestNames?: boolean;
}

export function buildPurchaseTicketItems(opts: PurchaseItemsOptions): TicketPurchaseItem[] {
	const people = Math.max(1, opts.peoplePerTicket ?? 1);
	return opts.guestNames.map((name, index) => {
		const ticket: TicketPurchaseItem = {};
		if (index % people !== 0) {
			// Companion: never gets the buyer's default name.
			if (opts.requireGuestNames) ticket.guest_name = name.trim();
		} else if (opts.requireTicketNames) {
			ticket.guest_name = name.trim() || (!opts.namesShown ? opts.defaultName : '');
		}
		if (opts.useHeldSeats && opts.heldSeatIds[index]) {
			ticket.seat_id = opts.heldSeatIds[index];
		}
		return ticket;
	});
}

/**
 * Pre-fill for the holder-name input of the ticket that is most likely the
 * buyer's own (`CheckoutSheet` picks it). Returns the name to write, or null to leave the
 * field alone — it only overwrites an empty field or a value it wrote itself
 * (`lastPrefill`), so anything the buyer typed sticks.
 */
export function soleHolderPrefill(
	current: string,
	lastPrefill: string,
	buyerName: string
): string | null {
	if (current !== '' && current !== lastPrefill) return null;
	return current === buyerName ? null : buyerName;
}

/**
 * Whether the cart buys exactly ONE ticket: one line with quantity 1. For a group
 * tier that is one group ticket, whatever its size (#1770), so its holder (person
 * index 0) is still the buyer's to prefill. Counting people instead would skip it.
 */
export function isSoleTicketCart(groups: ReadonlyArray<{ quantity: number }>): boolean {
	return groups.length === 1 && groups[0].quantity === 1;
}
