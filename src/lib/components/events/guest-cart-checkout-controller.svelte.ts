/**
 * Guest cart checkout controller (#853) over POST
 * /events/{event_id}/checkout/public — the guest mirror of
 * `cart-checkout-controller.svelte.ts`, sharing its two-step reserve →
 * checkout-session machinery (`cart-checkout-machinery.ts`, kind `'guest'`)
 * but with a distinct response shape (`GuestCheckoutResponseSchema`, which
 * adds the `message` email-confirmation branch and drops the ticket-modal
 * concern entirely) and its own error mapping: a 400 refusal whose
 * `next_step` has no guest-compatible path means "you need an account to do
 * that", which the sheet must surface as its own CTA rather than a generic
 * checkout-failed toast.
 */
import { createMutation, type QueryClient } from '@tanstack/svelte-query';
import { eventpublicguestGuestMultiTierCheckout } from '$lib/api';
import type { GuestCheckoutResponseSchema, GuestMultiTierCheckoutPayload } from '$lib/api';
import type { GuestCartCheckoutParams } from '../tickets/cart-payload';
import { fingerprintOf, heldAnswersOf } from '../tickets/purchase-key';
import type { LockedPersons } from '../tickets/cart-persons';
import {
	DayMemberRefusedError,
	isDayMemberRefusal,
	personValidationRefusal
} from './day-member-refusal';
import { CheckboxRefusedError } from '$lib/utils/checkbox-answers';
import type { SentAnswers } from '$lib/utils/checkout-session';
import { createCheckoutMachinery } from './cart-checkout-machinery';
import * as m from '$lib/paraglide/messages.js';
import { toast } from 'svelte-sonner';
import { CheckoutRefusedError, checkoutError, checkoutRefusedError } from './checkout-error';
import {
	extractApiErrorDetail,
	isCheckboxError,
	isGuestActionError
} from '$lib/utils/api-error-detail';
import { getEligibilityRefusalMessage } from '$lib/utils/eligibility';
import { readAttributionFromCurrentUrl } from '$lib/utils/attribution';

/** Next steps a guest can complete without an account (eligibility check). */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- module-level constant, never mutated, not read from a template
export const GUEST_COMPATIBLE_STEPS: ReadonlySet<string> = new Set([
	'purchase_ticket',
	'rsvp',
	'wait_for_event_to_open',
	'wait_for_open_spot',
	// members_excluded (BE #1316): the guest just picks another tier, no account needed.
	'choose_another_tier'
]);

/**
 * Thrown when a guest checkout is refused because an account is needed —
 * either the next required step (e.g. `become_member`) has no
 * guest-compatible path, or the entered
 * email already belongs to a non-guest account (`guest_account_exists`,
 * backend #952). The sheet must offer sign-in / create-account instead of
 * retrying; `email` (when known) prefills the sign-in form.
 */
export class GuestAccountRequiredError extends Error {
	readonly email?: string;
	/** The eligibility step that was refused, when the refusal names one. */
	readonly nextStep?: string;
	constructor(message: string, options?: { cause?: unknown; email?: string; nextStep?: string }) {
		super(message, { cause: options?.cause });
		this.name = 'GuestAccountRequiredError';
		this.email = options?.email;
		this.nextStep = options?.nextStep;
	}
}

/**
 * Thrown on the `guest_cart_too_large` 400 (backend #952): the non-online
 * cart's confirmation JWT would exceed the emailed-link URL budget. Not a
 * dead end — the sheet renders "log in" (authenticated checkout has no link
 * ceiling) and "split your purchase" CTAs, keeping the cart intact.
 */
export class GuestCartTooLargeError extends Error {
	readonly email?: string;
	constructor(message: string, options?: { cause?: unknown; email?: string }) {
		super(message, { cause: options?.cause });
		this.name = 'GuestCartTooLargeError';
		this.email = options?.email;
	}
}

/**
 * Pure mapping from a failed guest checkout response to a throwable Error.
 * Exported for unit testing; `mutationFn` is the only production caller. Any
 * side effect belonging to a branch (cache invalidation on 404) stays in the
 * mutation, not here. `email` is the address the guest entered — carried on
 * the account-flavored errors so the sign-in CTA can prefill it.
 */
export function mapGuestCheckoutError(
	error: unknown,
	status: number | undefined,
	email?: string
): Error {
	if (status === 404) {
		// Stale cart: a tier vanished or became invisible (spec §5).
		return new Error(m['cart.staleCart'](), { cause: error });
	}
	if (status === 403) {
		// The backend also 403s tier purchasability ("You are not allowed to
		// purchase from this tier.") on top of a closed sale window —
		// shape-safe: prefer the backend's own detail, fall back to the
		// sale-window copy rather than matching on message text.
		return new Error(extractApiErrorDetail(error) ?? m['cart.saleWindowClosed'](), {
			cause: error
		});
	}
	if (status === 422) {
		// Country rules refuse the sale (#1001): the translated detail, verbatim.
		return checkoutRefusedError(error);
	}
	if (status === 400) {
		// Machine-readable guest-action codes (backend #952, issue #912) come
		// FIRST — an unknown code falls through and degrades to the verbatim
		// detail via checkoutError below.
		if (isGuestActionError(error)) {
			if (error.code === 'guest_account_exists') {
				// The backend's detail is translated and says exactly this; the
				// CTA affordance comes from the error type, not the text.
				return new GuestAccountRequiredError(error.detail, { cause: error, email });
			}
			if (error.code === 'guest_cart_too_large') {
				// Frontend copy on purpose (issue #912): the message names the two
				// ways out, which the backend's detail does not.
				return new GuestCartTooLargeError(m['cart.guestCartTooLarge'](), {
					cause: error,
					email
				});
			}
		}
		// The runtime error payload can carry eligibility fields (next_step)
		// that are not part of the declared error type, so narrow from unknown.
		const nextStep =
			typeof error === 'object' && error !== null && 'next_step' in error
				? (error as { next_step?: unknown }).next_step
				: undefined;
		if (typeof nextStep === 'string' && !GUEST_COMPATIBLE_STEPS.has(nextStep)) {
			return new GuestAccountRequiredError(
				getEligibilityRefusalMessage(error) ?? m['cart.checkoutFailed'](),
				{ cause: error, email, nextStep }
			);
		}
	}
	return checkoutError(error, m['cart.checkoutFailed']());
}

/** Dependencies the guest cart checkout controller needs from the host component. */
export interface GuestCartCheckoutDeps {
	/** The event id used for the checkout call. */
	eventId: string;
	/**
	 * Invitation-link token id (`eventTokenDetails.id`) when the event page was
	 * loaded with `?et=`. Sent as `X-Event-Token` so the backend claims the
	 * link for the guest before eligibility and tier-access checks run
	 * (backend #923).
	 */
	eventToken?: string | null;
	queryClient: QueryClient;
	/** Called after any fully-successful purchase (clear the cart). */
	onPurchaseComplete: () => void;
	/**
	 * The `message` branch: no ticket exists client-side yet, the backend
	 * emailed a confirm link. Called with the backend's message and the email
	 * it was sent to, so the host can render the confirmation state.
	 */
	onEmailConfirmationPending: (message: string, email: string) => void;
	/** Called on any 400 refusal; the host uses it to re-load the Turnstile site
	 * key when the page rendered without one (backend still enforces the check). */
	onBadRequest?: () => void;
	/** The server dropped the reservation that held these answers. */
	onAnswersReleased?: (answers: SentAnswers) => void;
	/** The other people of the request, to lock while its payment is held (#1611). */
	getSentPersons?: () => LockedPersons;
}

/**
 * Rune-based checkout controller for the guest cart quick-buy flow.
 *
 * Owns the guest multi-tier checkout mutation and its success/error side
 * effects, keeping the host component focused on layout and local cart
 * state. Must be invoked during component initialization (it calls
 * `createMutation`).
 */
export function createGuestCartCheckoutController(deps: GuestCartCheckoutDeps) {
	const { eventId, eventToken, queryClient, onPurchaseComplete, onEmailConfirmationPending } = deps;

	// Checkbox answers of the held reservation: the buyer cannot change these.
	let lockedAnswers = $state.raw<SentAnswers | null>(null);

	// Shared reserve → checkout-session machinery (see cart-checkout-machinery.ts).
	// Guests have no "my status" to refresh on a retryable session failure, so
	// `onSessionFailure` is omitted — the reservation-retry handle still lets an
	// identical resubmit resume instead of re-reserving.
	const { reservationRetry, resumeHeldCheckout, withCheckoutSessionUrl } =
		createCheckoutMachinery<GuestCheckoutResponseSchema>({
			eventId,
			queryClient,
			kind: 'guest',
			onLockChange: (answers) => (lockedAnswers = answers),
			onReleased: deps.onAnswersReleased
		});

	/**
	 * Handle a successful guest cart checkout response. Unlike the authed
	 * controller there is no ticket modal to open; instead every branch calls
	 * `onPurchaseComplete` to clear the cart — including the `message` branch,
	 * where the reservation's HOLDS stay alive server-side for the emailed
	 * confirmation (released on confirm or expiry). The host is responsible for
	 * marking its own "handed off" state BEFORE clearing so the seat-hold
	 * release effect doesn't race the confirmation UI (ruling 8).
	 */
	async function handleCheckoutSuccess(response: GuestCheckoutResponseSchema, email: string) {
		if (!response) return;

		if (response.checkout_url) {
			// Online payment - redirect to Stripe.
			onPurchaseComplete();
			window.location.href = response.checkout_url;
			return;
		}

		if (response.message) {
			// The backend emailed a confirmation link: for non-online tiers, and for an
			// online cart when the event has questionnaires for guests (#2118). There is
			// no ticket to show yet, so the host renders its own success state.
			onEmailConfirmationPending(response.message, email);
			onPurchaseComplete();
			return;
		}

		// Defensive fallback: guests with a non-online cart normally get
		// `message` above, never `tickets` directly (that only happens after
		// the guest confirms by email). Handle it anyway in case the shape
		// ever changes, mirroring the authed controller's tickets branch.
		if (response.tickets && response.tickets.length > 0) {
			const ticketCount = response.tickets.length;
			const firstTicket = response.tickets[0];
			const isPending = firstTicket?.status === 'pending';

			if (isPending) {
				toast.success(m['eventPage.ticketReserved']({ count: ticketCount }), {
					description: m['eventPage.ticketReservedDesc'](),
					duration: 5000
				});
			} else {
				toast.success(m['eventPage.ticketClaimed']({ count: ticketCount }), {
					description: m['eventPage.ticketClaimedDesc'](),
					duration: 4000
				});
			}

			onPurchaseComplete();
		}
	}

	const checkoutCartMutation = createMutation(() => ({
		mutationFn: async (params: GuestCartCheckoutParams) => {
			const fingerprint = fingerprintOf(params);
			// Before `resume`: a dropped handle also drops the locked values.
			const persons = deps.getSentPersons?.();
			const resumed = await resumeHeldCheckout(fingerprint);
			if (resumed) return resumed;
			// The sheet sent no token because it expected a resume; the held reservation
			// is gone (expired server-side), so a fresh reserve would be rejected by the
			// token check. Stop here: the sheet stays open and asks for a token.
			if (params.resumeOnly && !params.turnstileToken) {
				throw new Error(m['eventPage.paymentStartFailedExpired']());
			}
			const body: GuestMultiTierCheckoutPayload = {
				items: params.items,
				email: params.email,
				first_name: params.first_name,
				last_name: params.last_name,
				...(params.pronouns ? { pronouns: params.pronouns } : {}),
				discount_code: params.discountCode || undefined,
				billing_info: params.billingInfo || undefined,
				attribution: readAttributionFromCurrentUrl(),
				...(params.checkboxes ? { checkboxes: params.checkboxes } : {}),
				...(params.note ? { note: params.note } : {}),
				...(params.turnstileToken ? { turnstile_token: params.turnstileToken } : {})
			};
			const response = await eventpublicguestGuestMultiTierCheckout({
				path: { event_id: eventId },
				body,
				...(eventToken ? { headers: { 'X-Event-Token': eventToken } } : {})
			});
			if (response.error) {
				// Before every status rule: these codes share statuses with other bodies.
				if (isCheckboxError(response.error)) throw new CheckboxRefusedError(response.error);
				if (isDayMemberRefusal(response.error)) throw new DayMemberRefusedError(response.error);
				const status = response.response?.status;
				if (status === 404) {
					queryClient.invalidateQueries({ queryKey: ['event-status', eventId] });
				}
				if (status === 400) deps.onBadRequest?.();
				const refused = status === 422 && personValidationRefusal(response.error, params.items);
				if (refused) throw refused;
				throw mapGuestCheckoutError(response.error, status, params.email);
			}
			return withCheckoutSessionUrl(response.data, fingerprint, heldAnswersOf(params, persons));
		},
		onSuccess: (response, params) => handleCheckoutSuccess(response, params.email),
		onError: (error: Error) => {
			// Errors the sheet renders with their own CTAs (sign-in /
			// split-the-purchase) skip the generic toast: guests always check out
			// through the sheet (`needsSheet` is unconditionally true for them),
			// whose inline `PurchaseErrorAlert` IS the feedback — a simultaneous
			// "Checkout failed" toast would contradict the actionable alert.
			if (error instanceof GuestAccountRequiredError || error instanceof GuestCartTooLargeError) {
				return;
			}
			// A country-rule refusal (422) is rendered inline as the sheet's
			// role="alert" on every path (the direct "Buy" opens the sheet for
			// it), so a toast on top would only announce it twice.
			if (error instanceof CheckoutRefusedError) return;
			// The sheet shows a checkbox or person refusal at its fields.
			if (error instanceof CheckboxRefusedError) return;
			if (error instanceof DayMemberRefusedError) return;
			toast.error(m['cart.checkoutFailed'](), { description: error.message, duration: 6000 });
		}
	}));

	return {
		checkoutCart: async (params: GuestCartCheckoutParams) => {
			await checkoutCartMutation.mutateAsync(params);
		},
		/**
		 * Pure peek: would `checkoutCart(params)` RESUME a held reservation
		 * instead of reserving afresh? Rebuilds the fingerprint the exact same
		 * way the mutation does (`fingerprintOf(params)`: the params minus the
		 * single-use `turnstileToken`, so a fresh token per attempt never
		 * defeats a resume — the two must never drift) and forwards to `reservationRetry.wouldResume`, which makes no
		 * network call and never consumes the held handle.
		 *
		 * Callers (the confirm-time best-available hold step) use this to skip
		 * re-holding seats: a resumed reservation already owns its holds from
		 * the original reserve call, so holding again would just release and
		 * reacquire the same block for nothing.
		 */
		wouldResume: (params: GuestCartCheckoutParams): boolean => {
			const fingerprint = fingerprintOf(params);
			return reservationRetry.wouldResume(fingerprint);
		},
		get lockedAnswers() {
			return lockedAnswers;
		},
		get isPending() {
			return checkoutCartMutation.isPending;
		}
	};
}
