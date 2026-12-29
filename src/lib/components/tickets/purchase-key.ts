/**
 * "The same purchase" (#1610), for the resume of a held reservation and for the
 * lock of its checkbox answers. The boxes are locked exactly when "Pay" with the
 * sent ticks would resume the reservation, so both sides use these functions.
 */
import type { CheckboxAnswerInput } from '$lib/api/generated/types.gen';
import type { SentAnswers } from '$lib/utils/checkout-session';
import type { CartCheckoutParams } from '../events/cart-checkout-controller.svelte';
import { sentAnswersOf, type GuestCartCheckoutParams } from './cart-payload';
import type { LockedPersons } from './cart-persons';

type CheckoutParams = CartCheckoutParams | GuestCartCheckoutParams;

/**
 * Resume fingerprint: the params minus the single-use Turnstile token and
 * `resumeOnly` (a fresh token must not defeat a resume).
 */
export function fingerprintOf(params: CheckoutParams): string {
	const { turnstileToken: _token, resumeOnly: _only, ...rest } = params as GuestCartCheckoutParams;
	return JSON.stringify(rest);
}

/**
 * The fingerprint with all boxes unticked: the ticks are left out, the ids are
 * not. With other boxes on the screen "Pay" cannot resume the reservation. The
 * other people (#1611) stay in it: `lockFor` compares with the held ones applied.
 */
export function purchaseKeyOf(params: CheckoutParams): string {
	const { items, ...rest } = params;
	return fingerprintOf({ ...withoutTicks(rest), items: items.map(withoutTicks) });
}

function withoutTicks<T extends { checkboxes?: CheckboxAnswerInput[] }>(part: T): T {
	if (!part.checkboxes) return part;
	return { ...part, checkboxes: part.checkboxes.map(({ id }) => ({ id, accepted: false })) };
}

/** The answers to keep next to the reservation of these params; none = `undefined`. */
export function heldAnswersOf(
	params: CheckoutParams,
	persons?: LockedPersons
): SentAnswers | undefined {
	const answers = sentAnswersOf(params.items, params.checkboxes, persons);
	return answers && { ...answers, purchaseKey: purchaseKeyOf(params) };
}

/**
 * The held answers, only while `current` is the purchase that they were sent with.
 * `current` builds the params of the screen with the held people in place.
 */
export function lockFor(
	held: SentAnswers | null,
	current: (held: SentAnswers) => CheckoutParams
): SentAnswers | null {
	return held && held.purchaseKey === purchaseKeyOf(current(held)) ? held : null;
}
