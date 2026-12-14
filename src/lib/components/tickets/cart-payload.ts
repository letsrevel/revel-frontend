/**
 * Pure builders mapping the EventCart onto the multi-tier checkout payload
 * (BE #846). One CheckoutGroupSchema per CartGroup. The tickets array reuses
 * buildPurchaseTicketItems so name/seat semantics stay byte-identical with the
 * legacy single-tier flow (the resume fingerprint depends on it).
 */
import type { CheckoutGroupSchema, BuyerBillingInfoSchema } from '$lib/api/generated/types.gen';
import type { CartGroup } from './cart.svelte';
import type { CartCheckoutParams } from '../events/cart-checkout-controller.svelte';
import { buildPurchaseTicketItems } from './purchase-items';
import { peoplePerTicket } from './cart.svelte';

export interface GuestCartIdentity {
	email: string;
	firstName?: string;
	lastName?: string;
}

export interface GuestCartCheckoutParams {
	items: CheckoutGroupSchema[];
	email: string;
	first_name?: string;
	last_name?: string;
	discountCode?: string;
	billingInfo?: BuyerBillingInfoSchema;
	/** Single-use Turnstile token. Deliberately NOT part of the checkout resume
	 * fingerprint (see guest-cart-checkout-controller): a fresh token per attempt
	 * must not defeat resuming a held reservation. */
	turnstileToken?: string;
	/** Set when the sheet sent no token because it assumed a held reservation
	 * would resume. The controller must then NOT fall through to a fresh
	 * (token-protected) reserve if the resume turns out to be impossible
	 * (e.g. the reservation expired server-side). Not part of the fingerprint. */
	resumeOnly?: boolean;
}

export interface CartPayloadOptions {
	requireTicketNames: boolean;
	/** Buyer's fallback holder name (defaultGuestName(userName)). */
	defaultName: string;
}

export function buildCartItems(
	groups: CartGroup[],
	opts: CartPayloadOptions
): CheckoutGroupSchema[] {
	return groups.map((group) => {
		const people = peoplePerTicket(group.tier);
		const names = Array.from(
			{ length: group.quantity * people },
			(_, i) => group.guestNames[i] ?? ''
		);
		const item: CheckoutGroupSchema = {
			tier_id: group.tier.id,
			tickets: buildPurchaseTicketItems({
				guestNames: names,
				requireTicketNames: opts.requireTicketNames,
				namesShown: opts.requireTicketNames,
				defaultName: opts.defaultName,
				heldSeatIds: group.seatIds,
				useHeldSeats: group.seatIds.length > 0,
				peoplePerTicket: people,
				requireGuestNames: group.tier.require_guest_names ?? false
			})
		};
		if (group.tier.price_type === 'pwyc' && group.pwycAmount != null) {
			item.pwyc_amount = Number.parseFloat(group.pwycAmount);
		}
		if (group.priceCategoryId) item.price_category_id = group.priceCategoryId;
		if (group.accessibleRequired) item.accessible_required = true;
		return item;
	});
}

/**
 * Construct a CartCheckoutParams object with normalized, undefined-safe values.
 *
 * Normalizes discountCode (trim, empty → undefined) and billingInfo (null →
 * undefined), ensuring the fingerprint never varies between ''/"  " and
 * undefined. Key order is fixed (items, discountCode, billingInfo) so
 * JSON.stringify() always produces byte-identical output for equivalent inputs.
 */
export function buildCartCheckoutParams(
	items: CheckoutGroupSchema[],
	discountCode: string,
	billingInfo: BuyerBillingInfoSchema | null
): CartCheckoutParams {
	const trimmedCode = discountCode.trim() || undefined;
	const normalizedBilling = billingInfo ?? undefined;

	// Build result with strict key order: items first, then optional discountCode, then optional billingInfo
	const result: CartCheckoutParams = { items };
	if (trimmedCode !== undefined) result.discountCode = trimmedCode;
	if (normalizedBilling !== undefined) result.billingInfo = normalizedBilling;
	return result;
}

/**
 * Construct a GuestCartCheckoutParams object with normalized, undefined-safe values.
 *
 * Normalizes email (trim, always present), first_name/last_name (trim, empty → undefined),
 * discountCode (trim, empty → undefined), and billingInfo (null → undefined), ensuring the
 * fingerprint never varies between ''/"  " and undefined. Key order is fixed
 * (items, email, first_name, last_name, discountCode, billingInfo) so JSON.stringify()
 * always produces byte-identical output for equivalent inputs. Email is part of the
 * identity, so different emails produce different fingerprints.
 */
export function buildGuestCartCheckoutParams(
	items: CheckoutGroupSchema[],
	identity: GuestCartIdentity,
	discountCode: string,
	billingInfo: BuyerBillingInfoSchema | null,
	turnstileToken?: string
): GuestCartCheckoutParams {
	const trimmedEmail = identity.email.trim();
	const trimmedFirstName = identity.firstName?.trim() || undefined;
	const trimmedLastName = identity.lastName?.trim() || undefined;
	const trimmedCode = discountCode.trim() || undefined;
	const normalizedBilling = billingInfo ?? undefined;

	// Build result with strict key order: items, email, first_name, last_name, discountCode, billingInfo
	const result: GuestCartCheckoutParams = { items, email: trimmedEmail };
	if (trimmedFirstName !== undefined) result.first_name = trimmedFirstName;
	if (trimmedLastName !== undefined) result.last_name = trimmedLastName;
	if (trimmedCode !== undefined) result.discountCode = trimmedCode;
	if (normalizedBilling !== undefined) result.billingInfo = normalizedBilling;
	if (turnstileToken) result.turnstileToken = turnstileToken;
	return result;
}
