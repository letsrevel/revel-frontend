import { createMutation, type QueryClient } from '@tanstack/svelte-query';
import {
	eventpublicattendanceGetMyEventStatus,
	eventpublicdiscoveryResumeCheckout,
	eventpublicdiscoveryCancelCheckout
} from '$lib/api';
import {
	getActiveTickets,
	isTicket,
	isUserStatusResponse,
	type EventTicketSchemaActual,
	type UserEventStatus
} from '$lib/utils/eligibility';
import { reloadPage } from '$lib/utils/reload-page';
import { isTemporaryFailureInBrowser } from '$lib/utils/temporary-failure';
import * as m from '$lib/paraglide/messages.js';
import { toast } from 'svelte-sonner';
import { checkoutError } from './checkout-error';

/** Dependencies the checkout controller needs from the host component. */
export interface CheckoutControllerDeps {
	/** The event id used for all checkout/status calls. */
	eventId: string;
	/** The invitation link of the page: without it, a private event answers 404. */
	eventToken?: string | null;
	queryClient: QueryClient;
	/** Current user's tickets (used to locate a pending payment to resume). */
	getUserTickets: () => EventTicketSchemaActual[];
	/** Push a refreshed user status into the host component state. */
	setUserStatus: (status: UserEventStatus) => void;
	/** The server answered the status request with a refusal: another try does not help. */
	onStatusRefused?: () => void;
	/** Show / hide the "my ticket" modal. */
	setShowMyTicketModal: (open: boolean) => void;
	/**
	 * Call the result when the server shows that the reservation which is held
	 * NOW is gone: its checkbox answers are then free again.
	 */
	captureReservationRelease?: () => () => void;
}

function hasPendingOnlinePayment(status: UserEventStatus): boolean {
	const tickets = isUserStatusResponse(status)
		? getActiveTickets(status)
		: isTicket(status)
			? [status]
			: [];
	return tickets.some(
		(t) => t.status === 'pending' && !!t.payment?.id && t.tier?.payment_method === 'online'
	);
}

/**
 * Rune-based checkout controller for the public event page.
 *
 * Owns the pending-ticket resume/cancel mutations and their success/error side
 * effects (the actual purchase path is the cart — see
 * `cart-checkout-controller.svelte.ts`), keeping the page component focused on
 * layout and local state. Must be invoked during component initialization (it
 * calls `createMutation`).
 */
export function createCheckoutController(deps: CheckoutControllerDeps) {
	const { eventId, queryClient, getUserTickets, setUserStatus, setShowMyTicketModal } = deps;

	/** The new status, or `null` when the request failed. */
	async function fetchUserStatus(onNotFound?: () => void): Promise<UserEventStatus | null> {
		try {
			const response = await eventpublicattendanceGetMyEventStatus({
				path: { event_id: eventId },
				...(deps.eventToken ? { headers: { 'X-Event-Token': deps.eventToken } } : {})
			});
			if (response.data) {
				setUserStatus(response.data);
				return response.data;
			}
			// The page shows this event, so a 404 is no refusal: this call could not see it.
			if (response.response?.status === 404) onNotFound?.();
			else if (!isTemporaryFailureInBrowser(response)) deps.onStatusRefused?.();
		} catch (err) {
			console.error('Failed to refresh user status:', err);
		}
		return null;
	}

	/**
	 * Refresh user status from the API
	 */
	async function refreshUserStatus() {
		await fetchUserStatus();
	}

	/**
	 * The person tries again after the status failed on load. On a 404 only the server can
	 * tell why: it has the invitation cookie, and it knows if the event is gone.
	 */
	async function retryUserStatus(): Promise<void> {
		await fetchUserStatus(reloadPage);
	}

	/**
	 * Refresh, and release the held reservation when no online payment is pending
	 * any more. With one left, the handle stays: if it is gone, the next "Pay"
	 * finds out. Returns `null`, and releases nothing, when the request failed.
	 */
	async function fetchAndRelease(): Promise<UserEventStatus | null> {
		const release = deps.captureReservationRelease?.();
		const status = await fetchUserStatus();
		if (status && !hasPendingOnlinePayment(status)) release?.();
		return status;
	}

	/** After a resume, a cancel or a step back from the payment page. */
	async function refreshAndRelease(): Promise<void> {
		await fetchAndRelease();
	}

	/** Refresh, then: does the user have tickets? `null` when the request failed. */
	async function refreshHasTickets(): Promise<boolean | null> {
		return (await fetchAndRelease()) && getUserTickets().length > 0;
	}

	// Resume payment mutation (for pending tickets with online payment)
	const resumePaymentMutation = createMutation(() => ({
		mutationFn: async (paymentId: string) => {
			const response = await eventpublicdiscoveryResumeCheckout({
				path: { payment_id: paymentId }
			});

			if (response.error) {
				throw checkoutError(response.error, 'Failed to resume checkout');
			}
			return response.data;
		},
		onSuccess: (data) => {
			// The resume endpoint returns a checkout_url - redirect to Stripe
			if (data?.checkout_url) {
				window.location.href = data.checkout_url;
			}
		},
		onError: async (error) => {
			// If session expired (404), refresh user status - tickets may have been cleaned up
			await refreshAndRelease();
			queryClient.invalidateQueries({ queryKey: ['event-status', eventId] });
			toast.error(m['eventPage.resumePaymentFailed'](), {
				description: error.message || m['eventPage.resumePaymentFailedDesc'](),
				duration: 5000
			});
		}
	}));

	// Cancel reservation mutation (for pending tickets with online payment)
	const cancelReservationMutation = createMutation(() => ({
		mutationFn: async (paymentId: string) => {
			const response = await eventpublicdiscoveryCancelCheckout({
				path: { payment_id: paymentId }
			});

			if (response.error) {
				throw checkoutError(response.error, 'Failed to cancel reservation');
			}
			return response.data;
		},
		onSuccess: async () => {
			// Close the modal
			setShowMyTicketModal(false);

			// Refresh user status to update tickets list
			await refreshAndRelease();

			// Invalidate cache
			queryClient.invalidateQueries({ queryKey: ['event-status', eventId] });

			toast.success(m['eventPage.reservationCancelled'](), {
				description: m['eventPage.reservationCancelledDesc'](),
				duration: 4000
			});
		},
		onError: async (error) => {
			await refreshAndRelease();
			toast.error(m['eventPage.cancelReservationFailed'](), {
				description: error.message || m['eventPage.cancelReservationFailedDesc'](),
				duration: 5000
			});
		}
	}));

	function handleResumePayment(paymentId: string) {
		resumePaymentMutation.mutate(paymentId);
	}

	/**
	 * Wrapper for EventActionSidebar that finds the first pending ticket's payment ID
	 * The sidebar doesn't know which ticket to resume, so we find it for them
	 */
	function handleResumePaymentFromSidebar() {
		const pendingTicket = getUserTickets().find((t) => t.status === 'pending' && t.payment?.id);
		if (pendingTicket?.payment?.id) {
			handleResumePayment(pendingTicket.payment.id);
		}
	}

	function handleCancelReservation(paymentId: string) {
		cancelReservationMutation.mutate(paymentId);
	}

	return {
		refreshUserStatus,
		retryUserStatus,
		refreshHasTickets,
		refreshAndRelease,
		resumePaymentMutation,
		cancelReservationMutation,
		handleResumePayment,
		handleResumePaymentFromSidebar,
		handleCancelReservation
	};
}
