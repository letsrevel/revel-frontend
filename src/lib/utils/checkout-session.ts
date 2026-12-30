/**
 * Two-step online checkout (#464 / backend #632).
 *
 * Online (Stripe) purchases are two requests: the checkout endpoints RESERVE
 * capacity (creating PENDING tickets/passes server-side) and return a
 * `reservation_id`; a second call to the matching checkout-session endpoint
 * creates the Stripe session and returns the URL to redirect to. The session
 * endpoints are idempotent (Stripe idempotency key = reservation_id), so
 * retrying after a network blip is safe and reuses the same Stripe session.
 * Abandoned reservations auto-expire server-side — no client-side cleanup.
 */
import {
	eventpublicticketsCheckoutSession,
	eventpublicguestGuestCheckoutSession,
	seriespassSeriesPassCheckoutSession
} from '$lib/api';
import type { LockedPersons } from '$lib/components/tickets/cart-persons';
import type { CheckboxTicks } from '$lib/utils/checkbox-answers';
import { extractErrorMessage } from '$lib/utils/errors';

/** Which checkout-session endpoint to hit (they differ by auth and URL). */
export type CheckoutSessionKind = 'user' | 'guest' | 'series-pass';

/** Structural shape shared by the three reserve responses. */
export interface ReserveResponseLike {
	checkout_url?: string | null;
	reservation_id?: string | null;
	requires_payment?: boolean;
}

/**
 * The reserve step succeeded but the Stripe-session step failed. The
 * reservation is still held server-side: callers can retry the session call
 * with `reservationId` (idempotent) unless `expired` is true (404 — unknown or
 * already reclaimed), in which case the purchase must restart from reserve.
 */
export class CheckoutSessionError extends Error {
	readonly reservationId: string;
	readonly expired: boolean;

	constructor(message: string, reservationId: string, expired: boolean) {
		super(message);
		this.name = 'CheckoutSessionError';
		this.reservationId = reservationId;
		this.expired = expired;
	}
}

/** Minimal structural result shape shared by the three session ops. */
interface SessionCallResult {
	data?: { checkout_url: string };
	error?: unknown;
	response?: Response;
}

const SESSION_CALLS: Record<
	CheckoutSessionKind,
	(reservationId: string) => Promise<SessionCallResult>
> = {
	user: (reservationId) =>
		eventpublicticketsCheckoutSession({ path: { reservation_id: reservationId } }),
	guest: (reservationId) =>
		eventpublicguestGuestCheckoutSession({ path: { reservation_id: reservationId } }),
	'series-pass': (reservationId) =>
		seriespassSeriesPassCheckoutSession({ path: { reservation_id: reservationId } })
};

/**
 * Create the Stripe checkout session for a held reservation and return its URL.
 *
 * @throws CheckoutSessionError when the call fails or returns no URL.
 */
export async function createCheckoutSession(
	kind: CheckoutSessionKind,
	reservationId: string
): Promise<string> {
	let response: SessionCallResult;
	try {
		response = await SESSION_CALLS[kind](reservationId);
	} catch (error) {
		// Network-level failure: the reservation is still held — retryable.
		throw new CheckoutSessionError(
			extractErrorMessage(error, 'Failed to start the payment.'),
			reservationId,
			false
		);
	}
	if (response.error || !response.data?.checkout_url) {
		throw new CheckoutSessionError(
			extractErrorMessage(response.error, 'Failed to start the payment.'),
			reservationId,
			response.response?.status === 404
		);
	}
	return response.data.checkout_url;
}

/**
 * What a reservation was made with and the buyer cannot change while it is held:
 * the checkbox answers and the other people. In memory only, never stored.
 */
export interface SentAnswers {
	event: CheckboxTicks;
	/** By tier id. */
	tiers: Record<string, CheckboxTicks>;
	/** The purchase that the answers were sent with (see `purchase-key.ts`). */
	purchaseKey?: string;
	/** By tier id; only tiers that allow other people (#1611). */
	persons?: LockedPersons;
}

export interface ReservationRetryHooks {
	/** The answers of the held reservation changed; `null` = nothing is locked. */
	onLockChange?: (answers: SentAnswers | null) => void;
	/** The server says that the reservation with these answers is gone. */
	onReleased?: (answers: SentAnswers) => void;
}

/**
 * Tracks a reservation whose session step is pending or failed, so that an
 * IDENTICAL retry replays only the (idempotent) session call instead of
 * re-reserving — a second reserve would strand the first reservation and can
 * trip `max_tickets_per_user`, which counts PENDING tickets.
 *
 * The `fingerprint` is a serialization of the purchase parameters (tier,
 * tickets, amount, billing, …): a retry with DIFFERENT parameters must not
 * resume the old reservation (it was priced/snapshotted at reserve time), so
 * the caller reserves afresh. Without checkbox answers a mismatch drops the
 * handle — the stale reservation is reclaimed server-side on expiry. With
 * answers the handle stays until a new reservation replaces it or the server
 * shows that it is gone: a refused new reserve leaves the old one alive.
 *
 * A reservation with checkbox answers or other people keeps them next to the
 * handle, in memory only. While the screen shows the same purchase, the buyer
 * cannot change them (`lockFor` in `purchase-key.ts`). The handle also survives a
 * successful `resume`, because the buyer can come back from Stripe again.
 */
export function createReservationRetry(
	kind: CheckoutSessionKind,
	hooks: ReservationRetryHooks = {}
) {
	let held: { reservationId: string; fingerprint: string; answers?: SentAnswers } | null = null;

	function drop(): void {
		const locked = !!held?.answers;
		held = null;
		if (locked) hooks.onLockChange?.(null);
	}

	/** The server says that the held reservation is gone (404, or cancelled). */
	function release(): void {
		const answers = held?.answers;
		drop();
		if (answers) hooks.onReleased?.(answers);
	}

	return {
		/** Record a reservation the moment the reserve step returns it. */
		remember(reservationId: string, fingerprint: string, answers?: SentAnswers): void {
			held = { reservationId, fingerprint, answers };
			hooks.onLockChange?.(answers ?? null);
		},

		/** Drop the handle (e.g. when the owning dialog closes). */
		clear: drop,

		release,

		/**
		 * Pure peek: would `resume(fingerprint)` attempt to resume this handle?
		 * No network call, and the handle is never consumed or dropped — callers
		 * use it to skip work that only a fresh reserve needs (e.g. re-holding a
		 * best-available seat block, which the resumed reservation already
		 * consumed at reserve time).
		 */
		wouldResume(fingerprint: string): boolean {
			return held !== null && held.fingerprint === fingerprint;
		},

		/**
		 * Try to resume a held reservation for an identical purchase. Returns
		 * the Stripe URL, or `null` when there is nothing to resume (no held
		 * reservation, different parameters, or the reservation expired) — in
		 * all `null` cases the caller should reserve afresh.
		 *
		 * @throws CheckoutSessionError on a still-retryable session failure
		 *         (the handle is kept for the next attempt).
		 *         Also when a reservation with checkbox answers is gone (`expired`):
		 *         the boxes are then unticked and the buyer answers again.
		 */
		async resume(fingerprint: string): Promise<string | null> {
			if (!held) return null;
			if (held.fingerprint !== fingerprint) {
				if (!held.answers) drop();
				return null;
			}
			// The handle can go away during the call (the status shows that it is gone).
			const hadAnswers = !!held.answers;
			try {
				const checkoutUrl = await createCheckoutSession(kind, held.reservationId);
				if (!held?.answers) held = null;
				return checkoutUrl;
			} catch (error) {
				if (error instanceof CheckoutSessionError && error.expired) {
					// With answers, a new reservation needs new ticks: stop here, so that
					// the old ones are never sent again without the buyer.
					release();
					if (!hadAnswers) return null;
				}
				throw error;
			}
		}
	};
}

/**
 * Resolve the Stripe URL for a reserve response, chaining the session call
 * when the new two-step contract applies.
 *
 * Returns the URL to redirect to, or `null` for free/offline results that are
 * already complete (tickets/pass returned directly).
 *
 * @throws CheckoutSessionError when the session step fails (see class docs).
 */
export async function resolveCheckoutUrl(
	reserve: ReserveResponseLike,
	kind: CheckoutSessionKind
): Promise<string | null> {
	// Defensive: a reserve response that already carries a URL (legacy shape).
	if (reserve.checkout_url) {
		return reserve.checkout_url;
	}
	if (reserve.requires_payment && reserve.reservation_id) {
		return createCheckoutSession(kind, reserve.reservation_id);
	}
	return null;
}
