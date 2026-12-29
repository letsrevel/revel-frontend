/**
 * "The same purchase" (#1610), for the resume of a held reservation and for the
 * lock of its checkbox answers. The boxes are locked exactly when "Pay" with the
 * sent ticks would resume the reservation, so both sides use these functions.
 */
import type { SentAnswers } from '$lib/utils/checkout-session';
import type { CartCheckoutParams } from '../events/cart-checkout-controller.svelte';
import { sentAnswersOf, type GuestCartCheckoutParams } from './cart-payload';

type CheckoutParams = CartCheckoutParams | GuestCartCheckoutParams;

/**
 * Resume fingerprint: the params minus the single-use Turnstile token and
 * `resumeOnly` (a fresh token must not defeat a resume).
 */
export function fingerprintOf(params: CheckoutParams): string {
	const { turnstileToken: _token, resumeOnly: _only, ...rest } = params as GuestCartCheckoutParams;
	return JSON.stringify(rest);
}

/** The fingerprint without the checkbox answers of the event and of the tiers. */
export function purchaseKeyOf(params: CheckoutParams): string {
	const { checkboxes: _event, items, ...rest } = params;
	return fingerprintOf({ ...rest, items: items.map(({ checkboxes: _tier, ...item }) => item) });
}

/** The answers to keep next to the reservation of these params; none = `undefined`. */
export function heldAnswersOf(params: CheckoutParams): SentAnswers | undefined {
	const answers = sentAnswersOf(params.items, params.checkboxes);
	return answers && { ...answers, purchaseKey: purchaseKeyOf(params) };
}

/** The held answers, only while `current` is the purchase that they were sent with. */
export function lockFor(
	held: SentAnswers | null,
	current: () => CheckoutParams
): SentAnswers | null {
	return held && held.purchaseKey === purchaseKeyOf(current()) ? held : null;
}
