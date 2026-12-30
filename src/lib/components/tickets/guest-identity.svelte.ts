/**
 * Guest buyer identity for the cart checkout sheet (#853 PR 4): the email
 * (and, for events with `require_ticket_names` on, first/last name) an
 * unauthenticated buyer supplies for a purchase. Lives for the sheet's
 * lifetime — the host (`+page.svelte`, Task 5) owns the instance. `clear()`
 * is called only on login mid-cart, NOT after a successful guest purchase —
 * that's deliberate, so a guest who buys again doesn't have to retype their
 * details.
 *
 * Names and pronouns are stored exactly as typed: a setter that trims would
 * delete the space in "De Luca" the moment it is typed (#1641). Every reader
 * trims (`guestIdentityError`, `buildGuestCartCheckoutParams`, the sheet's
 * holder prefill). The email is still trimmed on write: it cannot contain
 * spaces. `pronouns` are optional, so `guestIdentityError` does not read them.
 */
import { guestEmailOnlySchema } from '$lib/schemas/guestAttendance';

export class GuestIdentity {
	#email = $state('');
	#firstName = $state('');
	#lastName = $state('');
	pronouns = $state('');

	get email(): string {
		return this.#email;
	}
	set email(value: string) {
		this.#email = value.trim();
	}

	get firstName(): string {
		return this.#firstName;
	}
	set firstName(value: string) {
		this.#firstName = value;
	}

	get lastName(): string {
		return this.#lastName;
	}
	set lastName(value: string) {
		this.#lastName = value;
	}

	/** Reset every field to empty — called on login mid-cart only (NOT after a
	 * successful guest purchase; see the class doc). */
	clear(): void {
		this.#email = '';
		this.#firstName = '';
		this.#lastName = '';
		this.pronouns = '';
	}
}

export type GuestIdentityError = 'email' | 'names' | null;

/**
 * Pure submit-gate for the guest identity block, mirroring
 * `checkout-sheet-validation.ts`'s `sheetValidationError` shape (no runes,
 * unit-testable without mounting anything). Email is checked first — an
 * invalid/missing email always wins over missing names, matching the field
 * order in `GuestIdentityFields`. `requireNames` mirrors the sheet's
 * `requireTicketNames`: names are only ever collected (and only ever
 * required) when the event needs them on the ticket.
 */
export function guestIdentityError(
	identity: GuestIdentity,
	requireNames: boolean
): GuestIdentityError {
	if (!guestEmailOnlySchema.safeParse({ email: identity.email }).success) return 'email';
	if (requireNames && (!identity.firstName.trim() || !identity.lastName.trim())) return 'names';
	return null;
}
