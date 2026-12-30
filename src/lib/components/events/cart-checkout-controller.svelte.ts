/**
 * Cart checkout controller (#853) over POST /events/{event_id}/checkout — the
 * multi-tier cart endpoint that replaces the single-tier checkout flow.
 *
 * The two-step reserve → checkout-session machinery (`resumeHeldCheckout`,
 * `withCheckoutSessionUrl`, `sessionFailureError`) that this controller used to
 * define inline now lives in `cart-checkout-machinery.ts`, shared with the
 * guest cart controller (`guest-cart-checkout-controller.svelte.ts`) — this
 * controller's own behavior, error branches, toasts, and success flow are
 * unchanged, it just calls the extracted helpers. `handleCheckoutSuccess`
 * stays here: the guest response shape differs (a `message` email-confirmation
 * branch, no ticket-modal), so it isn't shared machinery.
 */
import { createMutation, type QueryClient } from '@tanstack/svelte-query';
import { eventpublicticketsMultiTierCheckout } from '$lib/api';
import type {
	CheckoutGroupSchema,
	MultiTierCheckoutPayload,
	BatchCheckoutResponse,
	BuyerBillingInfoSchema,
	CheckboxAnswerInput
} from '$lib/api/generated/types.gen';
import { CheckboxRefusedError } from '$lib/utils/checkbox-answers';
import type { SentAnswers } from '$lib/utils/checkout-session';
import { fingerprintOf, heldAnswersOf } from '../tickets/purchase-key';
import type { LockedPersons } from '../tickets/cart-persons';
import {
	DayMemberRefusedError,
	isDayMemberRefusal,
	personValidationRefusal
} from './day-member-refusal';
import { createCheckoutMachinery } from './cart-checkout-machinery';
import * as m from '$lib/paraglide/messages.js';
import { toast } from 'svelte-sonner';
import { CheckoutRefusedError, checkoutError, checkoutRefusedError } from './checkout-error';
import { extractApiErrorDetail, isCheckboxError } from '$lib/utils/api-error-detail';
import { readAttributionFromCurrentUrl } from '$lib/utils/attribution';

export interface CartCheckoutParams {
	items: CheckoutGroupSchema[];
	discountCode?: string;
	billingInfo?: BuyerBillingInfoSchema;
	/** Answers to the event's checkboxes; absent when the event has none. */
	checkboxes?: CheckboxAnswerInput[];
	/** The buyer's note for the organizers; absent when empty. */
	note?: string;
}

/** Dependencies the cart checkout controller needs from the host component. */
export interface CartCheckoutDeps {
	/** The event id used for the checkout call. */
	eventId: string;
	queryClient: QueryClient;
	/** Push a refreshed user status into the host component state. */
	refreshUserStatus: () => Promise<void>;
	/** Show / hide the "my ticket" modal. */
	setShowMyTicketModal: (open: boolean) => void;
	/** Called after any fully-successful purchase (clear the cart). */
	onPurchaseComplete: () => void;
	/** The server dropped the reservation that held these answers. */
	onAnswersReleased?: (answers: SentAnswers) => void;
	/** The other people of the request, to lock while its payment is held (#1611). */
	getSentPersons?: () => LockedPersons;
}

/**
 * Rune-based checkout controller for the cart quick-buy flow.
 *
 * Owns the multi-tier checkout mutation and its success/error side effects,
 * keeping the host component focused on layout and local cart state. Must be
 * invoked during component initialization (it calls `createMutation`).
 */
export function createCartCheckoutController(deps: CartCheckoutDeps) {
	const { eventId, queryClient, refreshUserStatus, setShowMyTicketModal, onPurchaseComplete } =
		deps;

	// Checkbox answers of the held reservation: the buyer cannot change these.
	let lockedAnswers = $state.raw<SentAnswers | null>(null);

	// Shared reserve → checkout-session machinery (see cart-checkout-machinery.ts):
	// resume/reserve/session-chaining semantics are byte-identical to before this
	// was extracted, just no longer defined inline. On a retryable session
	// failure, refresh the user status so the pending ticket's "Resume Payment"
	// action (which also recreates the session) appears.
	const { reservationRetry, resumeHeldCheckout, withCheckoutSessionUrl } =
		createCheckoutMachinery<BatchCheckoutResponse>({
			eventId,
			queryClient,
			kind: 'user',
			onSessionFailure: refreshUserStatus,
			onLockChange: (answers) => (lockedAnswers = answers),
			onReleased: deps.onAnswersReleased
		});

	/**
	 * Handle a successful cart checkout response. Unlike the single-tier
	 * controller there is no tier modal to close; instead `onPurchaseComplete`
	 * clears the cart after EITHER branch — the redirect branch clears it too,
	 * since the reservation now owns the tickets and "Resume payment" takes
	 * over if the buyer backs out of Stripe.
	 */
	async function handleCheckoutSuccess(response: BatchCheckoutResponse) {
		if (!response) return;

		// Check if we got tickets directly (free/offline payment)
		if (response.tickets && response.tickets.length > 0) {
			// Refresh user status to get updated tickets - this updates local state
			await refreshUserStatus();

			// Also invalidate TanStack Query cache for other components
			queryClient.invalidateQueries({ queryKey: ['event-status', eventId] });

			// Show success toast
			const ticketCount = response.tickets.length;
			const firstTicket = response.tickets[0];
			const isPending = firstTicket?.status === 'pending';

			if (isPending) {
				// Offline payment - ticket reserved but not yet paid
				toast.success(m['eventPage.ticketReserved']({ count: ticketCount }), {
					description: m['eventPage.ticketReservedDesc'](),
					duration: 5000
				});
			} else {
				// Free ticket claimed
				toast.success(m['eventPage.ticketClaimed']({ count: ticketCount }), {
					description: m['eventPage.ticketClaimedDesc'](),
					duration: 4000
				});
			}

			onPurchaseComplete();

			// Open ticket modal after a short delay to show the new ticket
			setTimeout(() => {
				setShowMyTicketModal(true);
			}, 500);
		}
		// Check if we got a checkout URL (redirect to Stripe)
		else if (response.checkout_url) {
			onPurchaseComplete();
			window.location.href = response.checkout_url;
		}
	}

	const checkoutCartMutation = createMutation(() => ({
		mutationFn: async (params: CartCheckoutParams) => {
			const fingerprint = fingerprintOf(params); // the builder fixes the key order
			// Before `resume`: a dropped handle also drops the locked values.
			const persons = deps.getSentPersons?.();
			const resumed = await resumeHeldCheckout(fingerprint);
			if (resumed) return resumed;
			const body: MultiTierCheckoutPayload = {
				items: params.items,
				discount_code: params.discountCode || undefined,
				billing_info: params.billingInfo || undefined,
				// Campaign tags read off the URL at reserve time — never stored anywhere
				// (#880). Not part of the resume fingerprint: a resumed reservation was
				// already stamped at first reserve.
				attribution: readAttributionFromCurrentUrl(),
				...(params.checkboxes ? { checkboxes: params.checkboxes } : {}),
				...(params.note ? { note: params.note } : {})
			};
			const response = await eventpublicticketsMultiTierCheckout({
				path: { event_id: eventId },
				body
			});
			if (response.error) {
				// Before every status rule: these codes share statuses with other bodies.
				if (isCheckboxError(response.error)) throw new CheckboxRefusedError(response.error);
				if (isDayMemberRefusal(response.error)) throw new DayMemberRefusedError(response.error);
				const status = response.response?.status;
				if (status === 404) {
					// Stale cart: a tier vanished or became invisible (spec §5).
					queryClient.invalidateQueries({ queryKey: ['event-status', eventId] });
					throw new Error(m['cart.staleCart'](), { cause: response.error });
				}
				if (status === 403) {
					// The backend also 403s tier purchasability ("You are not allowed
					// to purchase from this tier.") on top of a closed sale window —
					// shape-safe: prefer the backend's own detail, fall back to the
					// sale-window copy rather than matching on message text.
					throw new Error(extractApiErrorDetail(response.error) ?? m['cart.saleWindowClosed'](), {
						cause: response.error
					});
				}
				if (status === 422) {
					throw (
						personValidationRefusal(response.error, params.items) ??
						checkoutRefusedError(response.error)
					);
				}
				throw checkoutError(response.error, m['cart.checkoutFailed']());
			}
			return withCheckoutSessionUrl(response.data, fingerprint, heldAnswersOf(params, persons));
		},
		onSuccess: handleCheckoutSuccess,
		onError: (error: Error) => {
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
		checkoutCart: async (params: CartCheckoutParams) => {
			await checkoutCartMutation.mutateAsync(params);
		},
		/**
		 * Pure peek: would `checkoutCart(params)` RESUME a held reservation
		 * instead of reserving afresh? Rebuilds the fingerprint the exact same
		 * way the mutation does (`fingerprintOf(params)` — the two must never
		 * drift) and forwards to `reservationRetry.wouldResume`, which makes no
		 * network call and never consumes the held handle.
		 *
		 * Callers (the confirm-time best-available hold step) use this to skip
		 * re-holding seats: a resumed reservation already owns its holds from
		 * the original reserve call, so holding again would just release and
		 * reacquire the same block for nothing.
		 */
		wouldResume: (params: CartCheckoutParams): boolean => {
			return reservationRetry.wouldResume(fingerprintOf(params));
		},
		get lockedAnswers() {
			return lockedAnswers;
		},
		/**
		 * For a cancelled reservation: call now, then call the result when the
		 * server shows that it is gone. A newer reservation stays.
		 */
		captureRelease: (): (() => void) => {
			const held = lockedAnswers;
			// Without boxes the handle stays: the next attempt finds out by itself.
			return () => {
				if (held && held === lockedAnswers) reservationRetry.release();
			};
		},
		get isPending() {
			return checkoutCartMutation.isPending;
		}
	};
}
