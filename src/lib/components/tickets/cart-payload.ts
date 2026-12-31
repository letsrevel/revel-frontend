/**
 * Pure builders mapping the EventCart onto the multi-tier checkout payload
 * (BE #846). One CheckoutGroupSchema per CartGroup. The tickets array reuses
 * buildPurchaseTicketItems so name/seat semantics stay byte-identical with the
 * legacy single-tier flow (the resume fingerprint depends on it).
 */
import type {
	BuyerBillingInfoSchema,
	CheckboxAnswerInput,
	CheckoutGroupSchema
} from '$lib/api/generated/types.gen';
import { buildCheckboxAnswers, type CheckboxTicks } from '$lib/utils/checkbox-answers';
import type { SentAnswers } from '$lib/utils/checkout-session';
import type { CartGroup } from './cart.svelte';
import type { CartCheckoutParams } from '../events/cart-checkout-controller.svelte';
import { buildPurchaseTicketItems } from './purchase-items';
import { peoplePerTicket } from './cart.svelte';
import { applyLockedPersons, withDayMember, type LockedPersons } from './cart-persons';

export interface GuestCartIdentity {
	email: string;
	firstName?: string;
	lastName?: string;
	pronouns?: string;
}

export interface GuestCartCheckoutParams {
	items: CheckoutGroupSchema[];
	email: string;
	first_name?: string;
	last_name?: string;
	pronouns?: string;
	discountCode?: string;
	billingInfo?: BuyerBillingInfoSchema;
	/** Answers to the event's checkboxes; absent when the event has none. */
	checkboxes?: CheckboxAnswerInput[];
	/** The buyer's note for the organizers; absent when empty. */
	note?: string;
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
	/** Answers of a held reservation: a box or a person in them sends the sent value. */
	locked?: SentAnswers | null;
}

export function buildCartItems(
	groups: CartGroup[],
	opts: CartPayloadOptions
): CheckoutGroupSchema[] {
	return applyLockedPersons(groups, opts.locked?.persons).map((group) => {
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
			}).map((ticket, position) => withDayMember(ticket, group, position))
		};
		if (group.tier.price_type === 'pwyc' && group.pwycAmount != null) {
			item.pwyc_amount = Number.parseFloat(group.pwycAmount);
		}
		if (group.priceCategoryId) item.price_category_id = group.priceCategoryId;
		if (group.accessibleRequired) item.accessible_required = true;
		const checkboxes = buildCheckboxAnswers(group.tier.checkboxes, {
			...group.checkboxTicks,
			...opts.locked?.tiers[group.tier.id]
		});
		if (checkboxes.length > 0) item.checkboxes = checkboxes;
		return item;
	});
}

/**
 * What a request sent, to keep next to its reservation; no box and no person =
 * `undefined`. `persons` is `lockPersons` of the cart at the time of the request.
 */
export function sentAnswersOf(
	items: CheckoutGroupSchema[],
	eventAnswers: CheckboxAnswerInput[] | undefined,
	persons: LockedPersons = {}
): SentAnswers | undefined {
	const ticksOf = (answers: CheckboxAnswerInput[] | undefined): CheckboxTicks =>
		Object.fromEntries((answers ?? []).map((answer) => [answer.id, answer.accepted]));
	const tiers = items.filter((item) => item.checkboxes?.length);
	const hasPerson = items.some((item) => item.tickets?.some((ticket) => ticket.day_member));
	if (tiers.length === 0 && !eventAnswers?.length && !hasPerson) return undefined;
	const sent: SentAnswers = {
		event: ticksOf(eventAnswers),
		tiers: Object.fromEntries(tiers.map((item) => [item.tier_id, ticksOf(item.checkboxes)]))
	};
	if (Object.keys(persons).length > 0) sent.persons = persons;
	return sent;
}

/**
 * Construct a CartCheckoutParams object with normalized, undefined-safe values.
 *
 * Normalizes discountCode (trim, empty → undefined) and billingInfo (null →
 * undefined), ensuring the fingerprint never varies between ''/"  " and
 * undefined. Key order is fixed (items, discountCode, billingInfo) so
 * JSON.stringify() always produces byte-identical output for equivalent inputs.
 * The event's checkbox answers and then the trimmed note come last, each only
 * when there is one.
 */
export function buildCartCheckoutParams(
	items: CheckoutGroupSchema[],
	discountCode: string,
	billingInfo: BuyerBillingInfoSchema | null,
	checkboxes: CheckboxAnswerInput[] = [],
	note = ''
): CartCheckoutParams {
	const trimmedCode = discountCode.trim() || undefined;
	const normalizedBilling = billingInfo ?? undefined;

	// Build result with strict key order: items first, then optional discountCode, then optional billingInfo
	const result: CartCheckoutParams = { items };
	if (trimmedCode !== undefined) result.discountCode = trimmedCode;
	if (normalizedBilling !== undefined) result.billingInfo = normalizedBilling;
	if (checkboxes.length > 0) result.checkboxes = checkboxes;
	if (note.trim()) result.note = note.trim();
	return result;
}

/**
 * Construct a GuestCartCheckoutParams object with normalized, undefined-safe values.
 *
 * Normalizes email (trim, always present), first_name/last_name (trim, empty → undefined),
 * discountCode (trim, empty → undefined), and billingInfo (null → undefined), ensuring the
 * fingerprint never varies between ''/"  " and undefined. Key order is fixed
 * (items, email, first_name, last_name, pronouns, discountCode, billingInfo,
 * checkboxes, note) so JSON.stringify() always produces byte-identical output for
 * equivalent inputs; pronouns and note are trimmed and absent when empty. Email,
 * pronouns and note are part of the purchase: another value, another fingerprint.
 */
export function buildGuestCartCheckoutParams(
	items: CheckoutGroupSchema[],
	identity: GuestCartIdentity,
	discountCode: string,
	billingInfo: BuyerBillingInfoSchema | null,
	turnstileToken?: string,
	checkboxes: CheckboxAnswerInput[] = [],
	note = ''
): GuestCartCheckoutParams {
	const trimmedEmail = identity.email.trim();
	const trimmedFirstName = identity.firstName?.trim() || undefined;
	const trimmedLastName = identity.lastName?.trim() || undefined;
	const trimmedPronouns = identity.pronouns?.trim() || undefined;
	const trimmedCode = discountCode.trim() || undefined;
	const normalizedBilling = billingInfo ?? undefined;

	// Build result with strict key order (see the doc comment).
	const result: GuestCartCheckoutParams = { items, email: trimmedEmail };
	if (trimmedFirstName !== undefined) result.first_name = trimmedFirstName;
	if (trimmedLastName !== undefined) result.last_name = trimmedLastName;
	if (trimmedPronouns !== undefined) result.pronouns = trimmedPronouns;
	if (trimmedCode !== undefined) result.discountCode = trimmedCode;
	if (normalizedBilling !== undefined) result.billingInfo = normalizedBilling;
	if (checkboxes.length > 0) result.checkboxes = checkboxes;
	if (note.trim()) result.note = note.trim();
	if (turnstileToken) result.turnstileToken = turnstileToken;
	return result;
}
